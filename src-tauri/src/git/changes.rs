//! Changed files and diffs, read-only (SPEC-phase-2.md §4). With the same protections as
//! everything else in `git.rs`: nothing from the repository runs.

use super::{
    command_in, ensure_top_level, filter_overrides, run_in, run_limited, with_timeout, READ_TIMEOUT,
};
use crate::error::AppResult;
use crate::files::check_relative;
use serde::Serialize;
use std::path::Path;

/// Changes sent to the webview.
pub const MAX_CHANGES: usize = 5_000;
pub(super) const MAX_DIFF: u64 = 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ChangeKind {
    Added,
    Modified,
    Deleted,
    Renamed,
    Copied,
    TypeChanged,
}

/// One changed path. It can be changed in the index and, again, in the working folder.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    /// Relative to the repository. A nested repository ends with `/`.
    pub path: String,
    /// The path before a rename or copy.
    pub original: Option<String>,
    pub staged: Option<ChangeKind>,
    pub unstaged: Option<ChangeKind>,
    pub untracked: bool,
    pub conflict: bool,
    pub submodule: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Operation {
    Merge,
    Rebase,
    CherryPick,
    Revert,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Changes {
    /// At most [`MAX_CHANGES`].
    pub changes: Vec<Change>,
    pub total: usize,
    /// None when HEAD is detached.
    pub branch: Option<String>,
    pub has_commits: bool,
    /// What has to be finished first, outside DevLab.
    pub operation: Option<Operation>,
    /// "Name <email>", or None if it isn't set up.
    pub identity: Option<String>,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Diff {
    pub text: String,
    /// Only the start is included.
    pub truncated: bool,
}

/// Lists every changed file in `repo`, which must be canonical and allowed.
pub async fn read(repo: &Path) -> AppResult<Changes> {
    with_timeout(READ_TIMEOUT, async {
        let top = run_in(repo, &["rev-parse", "--show-toplevel"], &[]).await?;
        ensure_top_level(repo, &top.ok()?)?;
        let filters = filter_overrides(repo).await?;
        let status_args = [
            "status",
            "--porcelain=v2",
            "--branch",
            "--untracked-files=all",
            "--ignore-submodules=dirty",
            "--find-renames",
            "-z",
        ];
        // Without this, git makes up an identity from the computer's name.
        let only_config = [("user.useConfigOnly".to_string(), "true".to_string())];
        let (status, operation, identity) = tokio::try_join!(
            run_in(repo, &status_args, &filters),
            operation(repo),
            run_in(repo, &["var", "GIT_AUTHOR_IDENT"], &only_config),
        )?;

        let mut found = parse(&status.ok()?);
        found.operation = operation;
        found.identity = identity
            .ok()
            .ok()
            .and_then(|output| parse_identity(&String::from_utf8_lossy(&output)));
        Ok(found)
    })
    .await
}

/// What is in progress in `repo`, or None.
pub async fn operation(repo: &Path) -> AppResult<Option<Operation>> {
    let output = run_in(repo, &["rev-parse", "--absolute-git-dir"], &[]).await?;
    let git_dir = String::from_utf8_lossy(&output.ok()?).trim().to_string();
    Ok(operation_in(Path::new(&git_dir)))
}

/// `Name <email> 1700000000 +0000`
fn parse_identity(text: &str) -> Option<String> {
    let end = text.rfind('>')?;
    Some(text[..=end].trim().to_string())
}

fn operation_in(git_dir: &Path) -> Option<Operation> {
    [
        ("rebase-merge", Operation::Rebase),
        ("rebase-apply", Operation::Rebase),
        ("MERGE_HEAD", Operation::Merge),
        ("CHERRY_PICK_HEAD", Operation::CherryPick),
        ("REVERT_HEAD", Operation::Revert),
    ]
    .into_iter()
    .find(|(name, _)| git_dir.join(name).exists())
    .map(|(_, operation)| operation)
}

pub(super) fn kind(letter: Option<char>) -> Option<ChangeKind> {
    Some(match letter? {
        'A' => ChangeKind::Added,
        'M' => ChangeKind::Modified,
        'D' => ChangeKind::Deleted,
        'R' => ChangeKind::Renamed,
        'C' => ChangeKind::Copied,
        'T' => ChangeKind::TypeChanged,
        _ => return None,
    })
}

/// Parses `git status --porcelain=v2 --branch -z`.
fn parse(output: &[u8]) -> Changes {
    let text = String::from_utf8_lossy(output);
    let mut found = Changes {
        changes: Vec::new(),
        total: 0,
        branch: None,
        has_commits: true,
        operation: None,
        identity: None,
    };
    let mut records = text.split('\0');
    while let Some(record) = records.next() {
        let Some((record_type, rest)) = record.split_once(' ') else {
            continue;
        };
        // The path is the last field and may contain spaces. Before it: XY, the submodule
        // state, modes and hashes.
        let fields = match record_type {
            "#" => {
                match rest.split_once(' ') {
                    Some(("branch.oid", "(initial)")) => found.has_commits = false,
                    Some(("branch.head", name)) if name != "(detached)" => {
                        found.branch = Some(name.to_string());
                    }
                    _ => {}
                }
                continue;
            }
            "1" => 8,
            "2" => 9,
            "u" => 10,
            "?" => 1,
            _ => continue,
        };
        let original = (record_type == "2").then(|| records.next()).flatten();
        let mut parts = rest.splitn(fields, ' ');
        let (states, submodule) = if fields == 1 {
            ("", "")
        } else {
            (
                parts.next().unwrap_or_default(),
                parts.next().unwrap_or_default(),
            )
        };
        let Some(path) = parts.last().filter(|path| !path.is_empty()) else {
            continue;
        };
        found.total += 1;
        if found.changes.len() == MAX_CHANGES {
            continue;
        }
        let conflict = record_type == "u";
        let mut letters = states.chars();
        let (staged, unstaged) = (kind(letters.next()), kind(letters.next()));
        found.changes.push(Change {
            path: path.to_string(),
            original: original.map(str::to_string),
            staged: staged.filter(|_| !conflict),
            unstaged: unstaged.filter(|_| !conflict),
            untracked: record_type == "?",
            conflict,
            submodule: submodule.starts_with('S'),
        });
    }
    found
}

/// The diff of one file: what is staged, or what isn't. For a rename, also pass the
/// original path. Files that git doesn't track have no diff.
pub async fn diff(
    repo: &Path,
    path: &str,
    original: Option<&str>,
    staged: bool,
) -> AppResult<Diff> {
    check_relative(path)?;
    if let Some(original) = original {
        check_relative(original)?;
    }
    with_timeout(READ_TIMEOUT, async {
        let top = run_in(repo, &["rev-parse", "--show-toplevel"], &[]).await?;
        ensure_top_level(repo, &top.ok()?)?;
        // Comparing with the working folder reads files, which can run filters.
        let filters = filter_overrides(repo).await?;
        let mut args = vec![
            "--literal-pathspecs", // names like `a[1].txt` aren't patterns
            "diff",
            // Both are needed: a repository can choose a program in either way.
            "--no-ext-diff",
            "--no-textconv",
            // The user's settings can change the format, and look into submodules.
            "--no-color",
            "--no-relative",
            "--submodule=short",
            "--ignore-submodules=dirty",
            "--unified=3",
            "--inter-hunk-context=0",
            "--find-renames",
            "--src-prefix=a/",
            "--dst-prefix=b/",
        ];
        if staged {
            args.push("--cached");
        }
        args.push("--");
        args.push(path);
        args.extend(original);

        let mut output = run_limited(command_in(repo, &args, &filters), None, MAX_DIFF).await?;
        let truncated = output.truncated;
        let stdout = std::mem::take(&mut output.stdout);
        output.ok()?;
        Ok(Diff {
            text: String::from_utf8_lossy(&stdout).into_owned(),
            truncated,
        })
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_every_kind_of_change() {
        let hash = "0".repeat(40);
        let modes = "100644 100644 100644";
        let output = [
            "# branch.oid abc".to_string(),
            "# branch.head feat/a b".to_string(),
            format!("1 M. N... {modes} {hash} {hash} staged file.txt"),
            format!("1 .M N... {modes} {hash} {hash} unstaged.txt"),
            format!("1 MD N... {modes} {hash} {hash} both.txt"),
            format!("2 R. N... {modes} {hash} {hash} R100 new name.txt"),
            "old name.txt".to_string(),
            format!("1 .M SC.. {modes} {hash} {hash} module"),
            format!("u UU N... {modes} 100644 {hash} {hash} {hash} conflict.txt"),
            "? new file.txt".to_string(),
            "? nested/".to_string(),
            "! ignored".to_string(),
            "garbage".to_string(),
            String::new(),
        ]
        .join("\0");
        let found = parse(output.as_bytes());
        assert_eq!(found.branch.as_deref(), Some("feat/a b"));
        assert_eq!(found.total, 8);

        let get = |path: &str| {
            let change = found.changes.iter().find(|change| change.path == path);
            change.unwrap_or_else(|| panic!("{path}"))
        };
        let states = |path: &str| (get(path).staged, get(path).unstaged);
        use ChangeKind::{Deleted, Modified, Renamed};
        assert_eq!(states("staged file.txt"), (Some(Modified), None));
        assert_eq!(states("unstaged.txt"), (None, Some(Modified)));
        assert_eq!(states("both.txt"), (Some(Modified), Some(Deleted)));
        assert_eq!(states("new name.txt"), (Some(Renamed), None));
        assert_eq!(
            get("new name.txt").original.as_deref(),
            Some("old name.txt")
        );
        assert!(get("module").submodule && !get("both.txt").submodule);
        assert!(get("conflict.txt").conflict);
        assert_eq!(states("conflict.txt"), (None, None));
        assert!(get("new file.txt").untracked && get("nested/").untracked);
    }

    #[test]
    fn limits_the_list_but_counts_everything() {
        let output: String = (0..MAX_CHANGES + 10)
            .map(|index| format!("? f{index}\0"))
            .collect();
        let found = parse(output.as_bytes());
        assert_eq!(found.changes.len(), MAX_CHANGES);
        assert_eq!(found.total, MAX_CHANGES + 10);
    }

    #[test]
    fn reads_the_identity_without_its_date() {
        assert_eq!(
            parse_identity("Ann > Lee <ann@example.com> 1700000000 +0000\n").as_deref(),
            Some("Ann > Lee <ann@example.com>")
        );
        assert_eq!(parse_identity("nothing"), None);
    }
}
