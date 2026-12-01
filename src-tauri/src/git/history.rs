//! Commits and their diffs, read-only (SPEC-phase-2.md §6). Nothing from the repository
//! runs: `git show` would run its text converters, so this compares with `diff-tree`.
//!
//! The list starts at fixed commits ([`start`]). Otherwise, its pages would move when
//! there is a new commit. This way, a page never changes.

use super::changes::{Diff, MAX_DIFF};
use super::{command_in, ensure_top_level, failed, run_in, run_limited, run_with_input};
use super::{with_timeout, READ_TIMEOUT};
use crate::error::{AppError, AppResult};
use crate::security::text::readable;
use serde::Serialize;
use std::path::Path;

pub const PAGE: usize = 100;
/// Branches and tags. With more, only the newest are used.
pub const MAX_REFS: usize = 2_000;
/// For [`parse_log`].
const LOG_FORMAT: &str = "--format=%H%x00%P%x00%an%x00%at%x00%s";
const MAX_FILES: usize = 5_000;
const MAX_MESSAGE_CHARS: usize = 20_000;
const MAX_NAME_CHARS: usize = 300;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum LabelKind {
    Head,
    Branch,
    Remote,
    Tag,
}

/// The name of a branch or tag, next to its commit.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Label {
    pub hash: String,
    /// `main`, `origin/main` or `v1`. `HEAD` when it's detached.
    pub name: String,
    pub kind: LabelKind,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Start {
    /// Pass these to [`log`]. Empty if there are no commits.
    pub start: Vec<String>,
    pub labels: Vec<Label>,
    /// There are more branches or tags than [`MAX_REFS`].
    pub incomplete: bool,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogEntry {
    pub hash: String,
    pub parents: Vec<String>,
    pub author: String,
    /// Epoch milliseconds.
    pub time_ms: i64,
    pub subject: String,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogPage {
    /// At most [`PAGE`]. Every commit comes before its parents.
    pub commits: Vec<LogEntry>,
    pub more: bool,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitFile {
    pub path: String,
    /// The path before a rename or copy.
    pub original: Option<String>,
    pub kind: super::changes::ChangeKind,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitInfo {
    pub hash: String,
    pub parents: Vec<String>,
    /// "Name <email>"
    pub author: String,
    pub committer: String,
    pub author_time_ms: i64,
    pub commit_time_ms: i64,
    pub message: String,
    /// At most 5,000, compared with the first parent.
    pub files: Vec<CommitFile>,
    pub total_files: usize,
}

/// Only full hashes. Git would also accept options here, even through stdin.
fn check_hash(hash: &str) -> AppResult<()> {
    let valid = matches!(hash.len(), 40 | 64)
        && hash.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'));
    if valid {
        Ok(())
    } else {
        Err(AppError::invalid_input("This isn't a full commit hash."))
    }
}

async fn check_top(repo: &Path) -> AppResult<()> {
    let top = run_in(repo, &["rev-parse", "--show-toplevel"], &[]).await?;
    ensure_top_level(repo, &top.ok()?)
}

fn fields(output: &[u8]) -> Vec<String> {
    let text = String::from_utf8_lossy(output);
    text.split('\0').map(str::to_string).collect()
}

fn words(text: &str) -> Vec<String> {
    text.split_whitespace().map(str::to_string).collect()
}

/// Git allows dates from any year.
fn time_ms(text: &str) -> i64 {
    let seconds = text.trim().parse::<i64>().unwrap_or(0);
    // What a JavaScript date can hold.
    seconds.clamp(-8_640_000_000_000, 8_640_000_000_000) * 1000
}

/// Where the history starts now: at the current commit, or also at every branch. Labels
/// include all of them, and the tags.
pub async fn start(repo: &Path, all: bool) -> AppResult<Start> {
    with_timeout(READ_TIMEOUT, async {
        check_top(repo).await?;
        let count = format!("--count={}", MAX_REFS + 1);
        let refs_args = [
            "for-each-ref",
            "--sort=-creatordate",
            &count,
            // A tag can have an object of its own, which then points to the commit.
            "--format=%(refname)%00%(symref)%00%(objecttype)%00%(objectname)%00\
             %(*objecttype)%00%(*objectname)%00",
            "refs/heads",
            "refs/remotes",
            "refs/tags",
        ];
        let (head, branch, refs) = tokio::try_join!(
            run_in(
                repo,
                &["rev-parse", "--quiet", "--verify", "HEAD^{commit}"],
                &[]
            ),
            run_in(repo, &["symbolic-ref", "--quiet", "HEAD"], &[]),
            run_in(repo, &refs_args, &[]),
        )?;
        let head = (head.code == Some(0))
            .then(|| String::from_utf8_lossy(&head.stdout).trim().to_string());
        let mut found = parse_refs(&refs.ok()?, all);
        if let Some(head) = head {
            // Detached: no branch shows where HEAD is.
            if branch.code == Some(1) {
                found.labels.insert(
                    0,
                    Label {
                        hash: head.clone(),
                        name: "HEAD".to_string(),
                        kind: LabelKind::Head,
                    },
                );
            }
            if !found.start.contains(&head) {
                found.start.insert(0, head);
            }
        }
        Ok(found)
    })
    .await
}

fn parse_refs(output: &[u8], all: bool) -> Start {
    let values = fields(output);
    let mut found = Start {
        start: Vec::new(),
        labels: Vec::new(),
        incomplete: values.len() / 6 > MAX_REFS,
    };
    let mut seen = std::collections::HashSet::new();
    for record in values.as_chunks::<6>().0.iter().take(MAX_REFS) {
        let [name, symref, object_type, object, target_type, target] = record;
        let hash = match (object_type.as_str(), target_type.as_str()) {
            ("commit", _) => object,
            ("tag", "commit") => target,
            _ => continue, // a tag for something else
        };
        // Records end with a line break.
        let name = name.trim_start_matches('\n');
        let (name, kind) = if let Some(name) = name.strip_prefix("refs/heads/") {
            (name, LabelKind::Branch)
        } else if let Some(name) = name.strip_prefix("refs/remotes/") {
            (name, LabelKind::Remote)
        } else if let Some(name) = name.strip_prefix("refs/tags/") {
            (name, LabelKind::Tag)
        } else {
            continue;
        };
        // Such as origin/HEAD, which only points to another branch.
        if !symref.is_empty() {
            continue;
        }
        if all && kind != LabelKind::Tag && seen.insert(hash.clone()) {
            found.start.push(hash.clone());
        }
        found.labels.push(Label {
            hash: hash.clone(),
            name: readable(name, MAX_NAME_CHARS),
            kind,
        });
    }
    found
}

/// One page of the history of these commits, from [`start`].
pub async fn log(repo: &Path, start: &[String], skip: usize) -> AppResult<LogPage> {
    if start.len() > MAX_REFS + 1 {
        return Err(AppError::invalid_input(
            "There are too many commits to start from.",
        ));
    }
    for hash in start {
        check_hash(hash)?;
    }
    // Without any, git would start at HEAD.
    if start.is_empty() {
        return Ok(LogPage {
            commits: Vec::new(),
            more: false,
        });
    }
    with_timeout(READ_TIMEOUT, async {
        check_top(repo).await?;
        let skip = format!("--skip={skip}");
        let count = format!("--max-count={}", PAGE + 1);
        let args = [
            "log",
            "--date-order",
            &skip,
            &count,
            "--no-patch",
            "--no-show-signature",
            "--no-color",
            "--no-mailmap",
            "--encoding=UTF-8",
            "-z",
            LOG_FORMAT,
            "--stdin",
        ];
        let input = start.join("\n") + "\n";
        let output = run_with_input(command_in(repo, &args, &[]), Some(input.as_bytes())).await?;
        Ok(parse_log(&output.ok()?))
    })
    .await
}

/// The newest commits that changed this path, which the caller has to check. At most
/// [`PAGE`].
pub async fn of_file(repo: &Path, path: &str) -> AppResult<LogPage> {
    newest_of_file(repo, path, PAGE + 1).await
}

/// The hash of the last commit that changed a file, or None.
pub async fn last_of_file(repo: &Path, path: &str) -> AppResult<Option<String>> {
    let page = newest_of_file(repo, path, 1).await?;
    Ok(page.commits.into_iter().next().map(|commit| commit.hash))
}

async fn newest_of_file(repo: &Path, path: &str, max: usize) -> AppResult<LogPage> {
    with_timeout(READ_TIMEOUT, async {
        check_top(repo).await?;
        let head = run_in(
            repo,
            &["rev-parse", "--quiet", "--verify", "HEAD^{commit}"],
            &[],
        );
        if head.await?.code != Some(0) {
            // No commits yet.
            return Ok(LogPage {
                commits: Vec::new(),
                more: false,
            });
        }
        let count = format!("--max-count={max}");
        let args = [
            "--literal-pathspecs", // names like `a[1].md` aren't patterns
            "log",
            "--date-order",
            &count,
            "--no-patch",
            "--no-follow",
            "--no-show-signature",
            "--no-color",
            "--no-mailmap",
            "--encoding=UTF-8",
            "-z",
            LOG_FORMAT,
            "HEAD",
            "--",
            path,
        ];
        Ok(parse_log(&run_in(repo, &args, &[]).await?.ok()?))
    })
    .await
}

fn parse_log(output: &[u8]) -> LogPage {
    let mut commits: Vec<LogEntry> = fields(output)
        .as_chunks::<5>()
        .0
        .iter()
        .map(|[hash, parents, author, time, subject]| LogEntry {
            hash: hash.clone(),
            parents: words(parents),
            author: readable(author, MAX_NAME_CHARS),
            time_ms: time_ms(time),
            subject: readable(subject, MAX_NAME_CHARS),
        })
        .collect();
    let more = commits.len() > PAGE;
    commits.truncate(PAGE);
    LogPage { commits, more }
}

/// The commit, and its first parent.
async fn read_commit(repo: &Path, hash: &str) -> AppResult<CommitInfo> {
    check_hash(hash)?;
    check_top(repo).await?;
    let args = [
        "log",
        "--max-count=1",
        "--no-patch",
        "--no-show-signature",
        "--no-color",
        "--no-mailmap",
        "--encoding=UTF-8",
        "--format=%H%x00%P%x00%an <%ae>%x00%cn <%ce>%x00%at%x00%ct%x00%B",
        hash,
        "--",
    ];
    let output = run_in(repo, &args, &[]).await?.ok()?;
    let values = fields(&output);
    let [hash, parents, author, committer, author_time, commit_time, message] = values.as_slice()
    else {
        return Err(failed("Git returned a commit DevLab can't read."));
    };
    Ok(CommitInfo {
        hash: hash.clone(),
        parents: words(parents),
        author: readable(author, MAX_NAME_CHARS),
        committer: readable(committer, MAX_NAME_CHARS),
        author_time_ms: time_ms(author_time),
        commit_time_ms: time_ms(commit_time),
        message: message
            .lines()
            .map(|line| readable(&line.replace('\t', "    "), MAX_MESSAGE_CHARS))
            .collect::<Vec<_>>()
            .join("\n")
            .trim_end()
            .chars()
            .take(MAX_MESSAGE_CHARS)
            .collect(),
        files: Vec::new(),
        total_files: 0,
    })
}

/// Compares with the first parent, or with nothing for the first commit.
fn diff_tree<'a>(info: &'a CommitInfo, options: &[&'a str]) -> Vec<&'a str> {
    let mut args = vec![
        "--literal-pathspecs", // names like `a[1].txt` aren't patterns
        "diff-tree",
        "-r",
        "--no-commit-id",
        // Both are needed: a repository can choose a program in either way.
        "--no-ext-diff",
        "--no-textconv",
        "--no-color",
        "--no-relative",
        "--submodule=short",
        "--find-renames",
    ];
    args.extend(options);
    match info.parents.first() {
        Some(parent) => args.push(parent),
        None => args.push("--root"),
    }
    args.push(&info.hash);
    args.push("--");
    args
}

/// Everything about one commit. Merges are compared with their first parent.
pub async fn commit(repo: &Path, hash: &str) -> AppResult<CommitInfo> {
    with_timeout(READ_TIMEOUT, async {
        let mut info = read_commit(repo, hash).await?;
        let args = diff_tree(&info, &["--name-status", "-z"]);
        let output = run_in(repo, &args, &[]).await?.ok()?;
        (info.files, info.total_files) = parse_files(&output);
        Ok(info)
    })
    .await
}

/// Parses `--name-status -z`: `M NUL path NUL`, or `R100 NUL old NUL new NUL`.
fn parse_files(output: &[u8]) -> (Vec<CommitFile>, usize) {
    let values = fields(output);
    let mut values = values.into_iter();
    let mut files = Vec::new();
    let mut total = 0;
    while let Some(status) = values.next() {
        let Some(kind) = super::changes::kind(status.chars().next()) else {
            continue;
        };
        let two = status.starts_with(['R', 'C']);
        let original = if two { values.next() } else { None };
        let Some(path) = values.next() else {
            break;
        };
        total += 1;
        if files.len() < MAX_FILES {
            files.push(CommitFile {
                path,
                original,
                kind,
            });
        }
    }
    (files, total)
}

/// What a commit changed in one file. For a rename, also pass the original path.
pub async fn diff(repo: &Path, hash: &str, path: &str, original: Option<&str>) -> AppResult<Diff> {
    // These are only compared with names in the commit, never with files on the disk. So
    // names that can't exist here are fine.
    if [Some(path), original]
        .into_iter()
        .flatten()
        .any(|path| path.is_empty() || path.contains('\0'))
    {
        return Err(AppError::invalid_input("Invalid path."));
    }
    with_timeout(READ_TIMEOUT, async {
        let info = read_commit(repo, hash).await?;
        let options = [
            "--patch",
            "--unified=3",
            "--inter-hunk-context=0",
            "--src-prefix=a/",
            "--dst-prefix=b/",
        ];
        let mut args = diff_tree(&info, &options);
        args.push(path);
        args.extend(original);
        let output = run_limited(command_in(repo, &args, &[]), None, MAX_DIFF).await?;
        let truncated = output.truncated;
        Ok(Diff {
            text: String::from_utf8_lossy(&output.ok()?).into_owned(),
            truncated,
        })
    })
    .await
}

#[cfg(test)]
#[path = "history_tests.rs"]
mod tests;
