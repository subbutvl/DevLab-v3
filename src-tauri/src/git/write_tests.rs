use super::*;
use crate::git::changes::{ChangeKind, Operation};
use crate::git::tests::Repo;
use std::fs;
use tauri::async_runtime::block_on;

impl Repo {
    fn trusted(&self) -> Trusted {
        Trusted::for_test(&self.path)
    }

    fn stage(&self, paths: &[&str]) -> AppResult<()> {
        block_on(stage(&self.trusted(), &owned(paths)))
    }

    fn unstage(&self, paths: &[&str]) -> AppResult<()> {
        block_on(unstage(&self.trusted(), &owned(paths)))
    }

    fn commit_staged(&self, subject: &str, body: &str) -> AppResult<String> {
        block_on(commit(&self.trusted(), subject, body))
    }

    fn changes(&self) -> Changes {
        block_on(changes::read(&self.path)).unwrap()
    }

    fn diff(&self, path: &str, staged: bool) -> String {
        block_on(changes::diff(&self.path, path, None, staged))
            .unwrap()
            .text
    }

    /// Staged paths, in order.
    fn staged(&self) -> Vec<String> {
        let found = self.changes();
        let staged = found.changes.iter().filter(|c| c.staged.is_some());
        staged.map(|c| c.path.clone()).collect()
    }

    fn read(&self, name: &str) -> String {
        fs::read_to_string(self.path.join(name)).unwrap()
    }

    /// A hook that leaves proof that it ran.
    fn add_hook(&self, name: &str, script: &str) {
        let file = self.path.join(".git").join("hooks").join(name);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(&file, format!("#!/bin/sh\n{script}\n")).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&file, fs::Permissions::from_mode(0o755)).unwrap();
        }
    }
}

fn owned(paths: &[&str]) -> Vec<String> {
    paths.iter().map(|path| (*path).to_string()).collect()
}

#[test]
fn stages_and_unstages_exactly_these_files() {
    let repo = Repo::new();
    repo.write("a1.txt", "old");
    repo.write("gone.txt", "x");
    repo.write("kept.txt", "x");
    repo.commit("first");
    // As a pattern, the first one also matches a1.txt.
    for name in [
        "a[1].txt",
        "a1.txt",
        "--all",
        "-A",
        "über ✓.txt",
        "new/b c.txt",
    ] {
        repo.write(name, "new");
    }
    fs::remove_file(repo.path.join("gone.txt")).unwrap();
    repo.write("kept.txt", "changed");

    repo.stage(&["a[1].txt"]).unwrap();
    assert_eq!(repo.staged(), ["a[1].txt"]);
    repo.stage(&["--all", "-A", "über ✓.txt", "new/b c.txt", "gone.txt"])
        .unwrap();
    let mut staged = repo.staged();
    staged.sort();
    let mut expected = [
        "--all",
        "-A",
        "a[1].txt",
        "gone.txt",
        "new/b c.txt",
        "über ✓.txt",
    ];
    expected.sort_unstable();
    assert_eq!(staged, expected);

    repo.unstage(&["a[1].txt", "gone.txt", "--all"]).unwrap();
    let staged = repo.staged();
    assert_eq!(staged.len(), 3, "{staged:?}");
    // The files themselves don't change.
    assert_eq!(repo.read("a[1].txt"), "new");
    assert_eq!(repo.read("kept.txt"), "changed");
    assert!(!repo.path.join("gone.txt").exists());
}

#[test]
fn unstages_before_the_first_commit() {
    let repo = Repo::new();
    repo.write("a.txt", "a");
    repo.write("b.txt", "b");
    assert!(!repo.changes().has_commits);
    repo.stage(&["a.txt", "b.txt"]).unwrap();
    repo.unstage(&["a.txt"]).unwrap();
    assert_eq!(repo.staged(), ["b.txt"]);
    assert_eq!(repo.read("a.txt"), "a");
}

#[test]
fn unstages_both_sides_of_a_rename() {
    let repo = Repo::new();
    repo.write("old.txt", "the same content\n");
    repo.commit("first");
    fs::rename(repo.path.join("old.txt"), repo.path.join("new.txt")).unwrap();
    repo.stage(&["old.txt", "new.txt"]).unwrap();
    let found = repo.changes();
    assert_eq!(found.changes.len(), 1);
    assert_eq!(found.changes[0].staged, Some(ChangeKind::Renamed));
    assert_eq!(found.changes[0].original.as_deref(), Some("old.txt"));

    repo.unstage(&["new.txt", "old.txt"]).unwrap();
    assert!(repo.staged().is_empty());
    assert_eq!(repo.read("new.txt"), "the same content\n");
}

#[test]
fn refuses_paths_that_are_not_such_a_change() {
    let repo = Repo::new();
    repo.write("clean.txt", "x");
    repo.commit("first");
    repo.write("dir/a.txt", "x");
    repo.write("dir/b.txt", "x");
    repo.write("staged.txt", "x");
    repo.stage(&["staged.txt"]).unwrap();

    for path in [
        "dir",
        "clean.txt",
        "gone.txt",
        "*.txt",
        ":/",
        ":(top)dir/a.txt",
    ] {
        assert!(repo.stage(&[path]).is_err(), "{path}");
    }
    for path in [
        "",
        ".",
        "..",
        "../x",
        "dir/../dir/a.txt",
        "/dir/a.txt",
        ".git/config",
        "dir/",
    ] {
        assert!(repo.stage(&[path]).is_err(), "{path}");
        assert!(repo.unstage(&[path]).is_err(), "{path}");
    }
    // One bad path stops all of them.
    assert!(repo.stage(&["dir/a.txt", "clean.txt"]).is_err());
    assert!(repo.stage(&[]).is_err());
    assert!(repo.unstage(&["dir/a.txt"]).is_err()); // not staged
    assert_eq!(repo.staged(), ["staged.txt"]);
}

/// With its filter turned off, as for reading, the wrong content would be stored. For Git
/// LFS, that is the whole large file.
#[test]
fn stages_with_the_repositorys_own_filter() {
    let repo = Repo::new();
    repo.write(".gitattributes", "*.txt filter=up\n");
    repo.git(&["config", "filter.up.clean", "tr a-z A-Z"]);
    repo.git(&["config", "filter.up.required", "true"]);
    repo.write("a.txt", "hello");
    repo.stage(&["a.txt"]).unwrap();
    assert!(repo.diff("a.txt", true).contains("+HELLO"));
}

#[test]
fn commits_only_what_is_staged() {
    let repo = Repo::new();
    repo.write("a.txt", "a");
    repo.write("b.txt", "b");
    repo.stage(&["a.txt"]).unwrap();
    let subject = "Add \"a\" & $HOME `x` %PATH% ✓";
    let hash = repo
        .commit_staged(
            &format!("  {subject} "),
            "# not a comment\r\nSecond line\n\n",
        )
        .unwrap();
    assert!(hash.len() >= 4 && hash.chars().all(|c| c.is_ascii_hexdigit()));

    let log = std::process::Command::new("git")
        .arg("-C")
        .arg(&repo.path)
        .args(["log", "--format=%B", "--name-only"])
        .output()
        .unwrap();
    let log = String::from_utf8(log.stdout).unwrap();
    assert!(
        log.starts_with(&format!("{subject}\n\n# not a comment\nSecond line\n")),
        "{log}"
    );
    assert!(log.contains("a.txt") && !log.contains("b.txt"));
    assert!(repo.changes().changes[0].untracked); // b.txt is left as it was
}

#[test]
fn runs_hooks_and_shows_what_they_say() {
    let repo = Repo::new();
    repo.write("a.txt", "a");
    let marker = repo.payload("hook");
    repo.add_hook(
        "pre-commit",
        &format!("({marker}) < /dev/null\necho 'Line one'\necho '  fix: https://u:secret@example.com/x' >&2\nexit 1"),
    );
    repo.stage(&["a.txt"]).unwrap();
    let error = repo.commit_staged("message", "").unwrap_err();
    assert_eq!(error.code, ErrorCode::GitFailed);
    let detail = error.detail.unwrap();
    assert!(detail.contains("Line one\n"), "{detail}");
    assert!(detail.contains("  fix: https://example.com/x"), "{detail}");
    assert!(!detail.contains("secret"), "{detail}");
    assert_eq!(repo.payloads_run(), ["ran-hook"]);
    assert!(!repo.changes().has_commits);
    assert_eq!(repo.staged(), ["a.txt"]);

    repo.add_hook("pre-commit", "exit 0");
    repo.commit_staged("message", "").unwrap();
    assert!(repo.changes().changes.is_empty());
}

#[test]
fn never_opens_an_editor() {
    let repo = Repo::new();
    repo.git(&["config", "core.editor", &repo.payload("editor")]);
    repo.git(&["config", "commit.verbose", "true"]);
    repo.write("a.txt", "a");
    repo.stage(&["a.txt"]).unwrap();
    repo.commit_staged("message", "").unwrap();
    assert!(repo.payloads_run().is_empty());
}

#[test]
fn says_why_it_cannot_commit() {
    let repo = Repo::new();
    let message = |result: AppResult<String>| result.unwrap_err().message;
    assert_eq!(message(repo.commit_staged("x", "")), "Nothing is staged.");
    repo.write("a.txt", "a");
    repo.stage(&["a.txt"]).unwrap();
    let long = "x".repeat(MAX_SUBJECT_CHARS + 1);
    for subject in ["", "  ", "two\nlines", "a\0b", long.as_str()] {
        let error = repo.commit_staged(subject, "").unwrap_err();
        assert_eq!(error.code, ErrorCode::InvalidInput, "{subject:?}");
    }
    assert!(repo.commit_staged("x", "a\0b").is_err());
    assert!(!repo.changes().has_commits);
}

#[test]
fn never_makes_up_who_the_author_is() {
    let repo = Repo::new();
    repo.write("a.txt", "a");
    repo.stage(&["a.txt"]).unwrap();
    let mut found = repo.changes();
    assert_eq!(found.identity.as_deref(), Some("Test <test@example.com>"));
    assert_eq!(commit_problem(&found), None);
    found.identity = None;
    assert!(commit_problem(&found).unwrap().contains("name and email"));
}

#[test]
fn never_resolves_conflicts_or_finishes_a_merge() {
    let repo = Repo::new();
    repo.write("a.txt", "base\n");
    repo.commit("base");
    repo.git(&["checkout", "-q", "-b", "other"]);
    repo.write("a.txt", "other\n");
    repo.commit("other");
    repo.git(&["checkout", "-q", "main"]);
    repo.write("a.txt", "main\n");
    repo.commit("main");
    let merge = std::process::Command::new("git")
        .arg("-C")
        .arg(&repo.path)
        .args(["merge", "-q", "other"])
        .output()
        .unwrap();
    assert!(!merge.status.success());

    let found = repo.changes();
    assert_eq!(found.operation, Some(Operation::Merge));
    assert!(found.changes[0].conflict);
    let before = repo.read("a.txt");
    assert!(repo.stage(&["a.txt"]).is_err());
    assert!(repo.unstage(&["a.txt"]).is_err());
    repo.write("b.txt", "b");
    repo.stage(&["b.txt"]).unwrap();
    let error = repo.commit_staged("x", "").unwrap_err();
    assert!(error.message.contains("in progress"), "{error}");
    assert!(repo.changes().changes.iter().any(|change| change.conflict));
    assert_eq!(repo.read("a.txt"), before);
}

/// Both ways to choose a program for diffs, and a filter for the working folder.
#[test]
fn reading_changes_and_diffs_runs_nothing() {
    let repo = Repo::new();
    repo.write("a.txt", "one\n");
    repo.commit("first");
    repo.write(".gitattributes", "*.txt diff=evil filter=evil\n");
    let settings = [
        ("diff.external", "external"),
        ("diff.evil.command", "command"),
        ("diff.evil.textconv", "textconv"),
        ("filter.evil.clean", "clean"),
        ("filter.evil.process", "process"),
        ("core.fsmonitor", "fsmonitor"),
    ];
    for (key, name) in settings {
        repo.git(&["config", key, &repo.payload(name)]);
    }
    repo.add_hook("post-index-change", &repo.payload("hook"));
    repo.write("a.txt", "two\n");
    assert_eq!(repo.changes().changes.len(), 2);
    let diff = repo.diff("a.txt", false);
    assert!(diff.contains("-one\n+two\n"), "{diff}");
    assert_eq!(repo.diff("a.txt", true), "");
    assert!(repo.payloads_run().is_empty(), "{:?}", repo.payloads_run());

    // Proof that the attack works: plain git falls for it.
    let _ = std::process::Command::new("git")
        .arg("-C")
        .arg(&repo.path)
        .args(["--no-pager", "diff"])
        .output();
    assert!(!repo.payloads_run().is_empty());
}

#[test]
fn diffs_are_literal_limited_and_independent_of_settings() {
    let repo = Repo::new();
    repo.write("a[1].txt", "one\n");
    repo.write("a1.txt", "one\n");
    repo.commit("first");
    for setting in [
        ["color.ui", "always"],
        ["diff.noprefix", "true"],
        ["diff.mnemonicPrefix", "true"],
        ["diff.context", "0"],
        ["diff.submodule", "diff"],
        ["diff.wordRegex", "."],
    ] {
        repo.git(&["config", setting[0], setting[1]]);
    }
    repo.write("a[1].txt", "two\n");
    repo.write("a1.txt", "two\n");
    let diff = repo.diff("a[1].txt", false);
    assert!(diff.contains("--- a/a[1].txt\n+++ b/a[1].txt\n"), "{diff}");
    assert!(!diff.contains("a1.txt") && !diff.contains('\u{1b}'));

    repo.write("a1.txt", &"a long line of text\n".repeat(100_000));
    let diff = block_on(changes::diff(&repo.path, "a1.txt", None, false)).unwrap();
    assert!(diff.truncated && diff.text.len() <= 1024 * 1024);

    for path in ["", "../x", ".git/config", "a/../b", "/x"] {
        let result = block_on(changes::diff(&repo.path, path, None, false));
        assert!(result.is_err(), "{path}");
        let result = block_on(changes::diff(&repo.path, "a1.txt", Some(path), true));
        assert!(result.is_err(), "original {path}");
    }
}

#[test]
fn refuses_a_repository_whose_files_are_elsewhere() {
    let repo = Repo::new();
    let other = repo.base.join("other");
    fs::create_dir(&other).unwrap();
    fs::write(other.join("a.txt"), "x").unwrap();
    repo.git(&["config", "core.worktree", &other.to_string_lossy()]);
    assert!(block_on(changes::read(&repo.path)).is_err());
    assert!(repo.stage(&["a.txt"]).is_err());
    assert!(repo.commit_staged("x", "").is_err());
}

#[test]
fn allows_one_write_at_a_time_in_each_repository() {
    let (one, two) = (Repo::new(), Repo::new());
    let locks = WriteLocks::default();
    let held = locks.lock(&one.trusted()).unwrap();
    assert_eq!(
        locks.lock(&one.trusted()).unwrap_err().code,
        ErrorCode::Conflict
    );
    assert!(locks.lock(&two.trusted()).is_ok());
    drop(held);
    assert!(locks.lock(&one.trusted()).is_ok());
}
