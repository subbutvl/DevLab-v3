//! A repository for a new project (SPEC-phase-4.md §6).

use super::changes;
use super::write::{commit, stage};
use super::{in_repository, init_project, program};
use crate::error::ErrorCode;
use crate::security::trusted::Trusted;
use std::fs;
use std::path::PathBuf;
use tauri::async_runtime::block_on;

struct Setup {
    _dir: tempfile::TempDir,
    root: PathBuf,
    project: PathBuf,
}

fn setup() -> Setup {
    let dir = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(dir.path()).unwrap().join("root");
    let project = root.join("my-app");
    fs::create_dir_all(project.join("src")).unwrap();
    fs::write(project.join(".gitignore"), "bin/\n").unwrap();
    fs::write(project.join("src/a.txt"), "a").unwrap();
    Setup {
        _dir: dir,
        root,
        project,
    }
}

impl Setup {
    fn init(&self, dir: &std::path::Path) -> crate::error::AppResult<()> {
        block_on(async { init_project(dir, std::slice::from_ref(&self.root)).await })
    }
}

#[test]
fn creates_a_repository_without_hooks_and_changes_no_file() {
    let setup = setup();
    assert!(!in_repository(&setup.project));
    setup.init(&setup.project).unwrap();
    assert!(in_repository(&setup.project));
    assert!(!in_repository(&setup.root));
    let git = setup.project.join(".git");
    let hooks = fs::read_dir(git.join("hooks")).map_or(0, Iterator::count);
    assert_eq!(hooks, 0);
    let head = fs::read_to_string(git.join("HEAD")).unwrap();
    assert_eq!(head.trim(), "ref: refs/heads/main");
    assert_eq!(
        fs::read_to_string(setup.project.join("src/a.txt")).unwrap(),
        "a"
    );

    // Nothing is staged, and ignored files don't count.
    fs::create_dir(setup.project.join("bin")).unwrap();
    fs::write(setup.project.join("bin/out.txt"), "x").unwrap();
    let found = block_on(changes::read(&setup.project)).unwrap();
    let paths: Vec<_> = found.changes.iter().map(|c| c.path.as_str()).collect();
    assert_eq!(paths, [".gitignore", "src/a.txt"]);
    assert!(found
        .changes
        .iter()
        .all(|c| c.untracked && c.staged.is_none()));
}

#[test]
fn never_creates_one_in_a_repository() {
    let setup = setup();
    setup.init(&setup.project).unwrap();
    let before = fs::read_to_string(setup.project.join(".git/config")).unwrap();
    for dir in [setup.project.clone(), setup.project.join("src")] {
        let error = setup.init(&dir).unwrap_err();
        assert_eq!(error.code, ErrorCode::Conflict, "{}", dir.display());
    }
    assert!(!setup.project.join("src/.git").exists());
    let after = fs::read_to_string(setup.project.join(".git/config")).unwrap();
    assert_eq!(after, before);
}

#[test]
fn a_file_or_link_called_git_counts_too() {
    let file = setup();
    fs::write(file.project.join(".git"), "gitdir: elsewhere").unwrap();
    assert_eq!(
        file.init(&file.project).unwrap_err().code,
        ErrorCode::Conflict
    );

    // Above the scan root too.
    let above = setup();
    fs::create_dir(above.root.parent().unwrap().join(".git")).unwrap();
    assert!(in_repository(&above.project));
    assert!(above.init(&above.project).is_err());
    assert!(!above.project.join(".git").exists());
}

#[cfg(unix)]
#[test]
fn a_broken_link_called_git_counts_too() {
    let setup = setup();
    std::os::unix::fs::symlink("/does/not/exist", setup.project.join(".git")).unwrap();
    assert!(setup.init(&setup.project).is_err());
}

#[test]
fn never_turns_a_scan_root_into_a_repository() {
    let setup = setup();
    let above = setup.root.parent().unwrap().to_path_buf();
    for dir in [setup.root.clone(), above] {
        let error = setup.init(&dir).unwrap_err();
        assert_eq!(error.code, ErrorCode::InvalidInput);
        assert!(!dir.join(".git").exists());
    }
    // A scan root inside of the folder counts too.
    let inner = [setup.root.clone(), setup.project.join("src")];
    let result = block_on(async { init_project(&setup.project, &inner).await });
    assert!(result.is_err());
    assert!(!setup.project.join(".git").exists());
}

#[test]
fn the_first_commit_has_exactly_the_shown_files() {
    let setup = setup();
    setup.init(&setup.project).unwrap();
    let run = |args: &[&str]| {
        assert!(std::process::Command::new(program())
            .arg("-C")
            .arg(&setup.project)
            .args(args)
            .env_remove("GIT_DIR")
            .status()
            .unwrap()
            .success());
    };
    run(&["config", "user.name", "Test"]);
    run(&["config", "user.email", "test@example.com"]);
    run(&["config", "commit.gpgsign", "false"]);
    let shown: Vec<_> = block_on(changes::read(&setup.project))
        .unwrap()
        .changes
        .into_iter()
        .map(|change| change.path)
        .collect();
    // It appears after the user saw the list.
    fs::write(setup.project.join("secret.txt"), "later").unwrap();

    let repo = Trusted::for_test(&setup.project);
    block_on(stage(&repo, &shown)).unwrap();
    let hash = block_on(commit(&repo, "Initial commit", "")).unwrap();
    assert!(!hash.is_empty());
    let left = block_on(changes::read(&setup.project)).unwrap();
    let left: Vec<_> = left.changes.iter().map(|c| c.path.as_str()).collect();
    assert_eq!(left, ["secret.txt"]);
}
