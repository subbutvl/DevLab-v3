use super::*;
use crate::git::tests::Repo;
use crate::health::tests::link_dir;
use std::fs;
use tauri::async_runtime::block_on;

/// Instead of the real trash: renames the folder to `<name>.moved`, next to it.
fn fake_trash(path: &Path) -> AppResult<()> {
    let name = path.file_name().unwrap().to_string_lossy();
    fs::rename(path, path.with_file_name(format!("{name}.moved")))
        .map_err(|error| AppError::io("Couldn't move it.", &error))
}

fn strings(items: &[&str]) -> Vec<String> {
    items.iter().map(|item| (*item).to_string()).collect()
}

fn clean_now(project: &Path, artifacts: &[&str]) -> Vec<FolderResult> {
    let cancel = AtomicBool::new(false);
    block_on(clean(
        project,
        &strings(artifacts),
        &cancel,
        fake_trash,
        &mut || {},
    ))
}

fn check_now(project: &Path, artifacts: &[&str]) -> Vec<FolderResult> {
    let cancel = Arc::new(AtomicBool::new(false));
    block_on(check(
        project,
        &strings(artifacts),
        &cancel,
        health::MAX_ENTRIES,
        &mut || {},
    ))
}

fn codes(results: &[FolderResult]) -> Vec<Option<ErrorCode>> {
    results
        .iter()
        .map(|r| r.error.as_ref().map(|e| e.code))
        .collect()
}

/// A project that isn't in a repository, a folder next to it, and a link to that folder.
fn project() -> (tempfile::TempDir, PathBuf, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let base = dunce::canonicalize(dir.path()).unwrap();
    let project = base.join("app");
    let outside = base.join("outside");
    for folder in [
        project.join("node_modules").join("pkg"),
        project.join("dist"),
        outside.clone(),
    ] {
        fs::create_dir_all(folder).unwrap();
    }
    fs::write(
        project.join("node_modules").join("pkg").join("a.js"),
        "12345",
    )
    .unwrap();
    fs::write(project.join("dist").join("app.js"), "123").unwrap();
    fs::write(project.join("README.md"), "keep").unwrap();
    fs::write(outside.join("secret.txt"), "keep").unwrap();
    link_dir(&outside, &project.join("linked"));
    (dir, project, outside)
}

#[test]
fn moves_only_real_folders_inside_the_project() {
    let (_dir, project, outside) = project();
    link_dir(&outside, &project.join("dist").join("out"));
    let results = clean_now(
        &project,
        &[
            "node_modules",
            "..",
            "../outside",
            "linked",
            "README.md",
            "gone",
            "dist",
        ],
    );
    assert_eq!(
        codes(&results),
        [
            None,
            Some(ErrorCode::InvalidInput),
            Some(ErrorCode::InvalidInput),
            Some(ErrorCode::InvalidInput),
            Some(ErrorCode::InvalidInput),
            Some(ErrorCode::NotFound),
            None,
        ]
    );
    assert!(!project.join("node_modules").exists());
    assert!(project.join("node_modules.moved/pkg/a.js").exists());
    // Only the link inside dist moved with it; what it points to is still there.
    assert!(project.join("dist.moved").exists());
    assert!(outside.join("secret.txt").exists());
    assert!(project.join("linked").exists());
    assert!(project.join("README.md").exists());
}

#[test]
fn refuses_a_folder_behind_a_link() {
    let (_dir, project, outside) = project();
    fs::create_dir_all(outside.join("node_modules")).unwrap();
    let results = clean_now(&project, &["linked/node_modules", "linked/../dist"]);
    assert_eq!(
        codes(&results),
        [Some(ErrorCode::InvalidInput), Some(ErrorCode::InvalidInput)]
    );
    assert!(outside.join("node_modules").exists());
    assert!(project.join("dist").exists());
}

#[test]
fn checking_measures_and_changes_nothing() {
    let (_dir, project, _) = project();
    let results = check_now(&project, &["node_modules", "dist", "gone", ".."]);
    let sizes: Vec<_> = results.iter().map(|r| r.bytes).collect();
    assert_eq!(sizes, [Some(5), Some(3), None, None]);
    assert_eq!(
        codes(&results),
        [
            None,
            None,
            Some(ErrorCode::NotFound),
            Some(ErrorCode::InvalidInput)
        ]
    );
    assert!(project.join("node_modules").exists() && project.join("dist").exists());
}

#[test]
fn keeps_folders_with_files_that_git_tracks() {
    let repo = Repo::new();
    repo.write(".gitignore", "node_modules/\n");
    repo.write("dist/app.js", "built and committed");
    repo.write("cache", "a tracked file");
    repo.commit("first");
    repo.write("node_modules/pkg/a.js", "1");
    // Without literal pathspecs, `[c]ache` would match the tracked file `cache`.
    repo.write("[c]ache/a.js", "1");
    // Ignored, but one file in it was added anyway.
    repo.write("build/forced.txt", "1");
    repo.git(&["add", "build/forced.txt"]);

    let results = clean_now(&repo.path, &["node_modules", "dist", "[c]ache", "build"]);
    assert_eq!(
        codes(&results),
        [
            None,
            Some(ErrorCode::Conflict),
            None,
            Some(ErrorCode::Conflict)
        ]
    );
    assert!(results[1]
        .error
        .as_ref()
        .unwrap()
        .message
        .contains("Git tracks"));
    assert!(repo.path.join("dist/app.js").exists());
    assert!(repo.path.join("build/forced.txt").exists());
    assert!(!repo.path.join("node_modules").exists());
}

#[test]
fn keeps_folders_of_a_project_inside_a_larger_repository() {
    let repo = Repo::new();
    repo.write("packages/web/node_modules/a.js", "1");
    let project = repo.path.join("packages").join("web");
    let results = clean_now(&project, &["node_modules"]);
    assert_eq!(codes(&results), [Some(ErrorCode::Conflict)]);
    assert!(project.join("node_modules/a.js").exists());
}

#[test]
fn keeps_folders_when_git_cant_read_the_repository() {
    let (_dir, project, _) = project();
    // Not a repository that git can read.
    fs::write(project.join(".git"), "gitdir: ../nowhere").unwrap();
    let results = clean_now(&project, &["node_modules"]);
    assert_eq!(codes(&results), [Some(ErrorCode::Conflict)]);
    assert!(project.join("node_modules").exists());
}

#[test]
fn stops_before_the_next_folder_when_cancelled() {
    let (_dir, project, _) = project();
    let cancel = AtomicBool::new(false);
    let mut seen = 0;
    let results = block_on(clean(
        &project,
        &strings(&["node_modules", "dist"]),
        &cancel,
        fake_trash,
        &mut || {
            seen += 1;
            cancel.store(true, Ordering::Relaxed);
        },
    ));
    assert_eq!((results.len(), seen), (1, 1));
    assert!(project.join("dist").exists());
}

#[test]
fn a_failed_move_keeps_the_folder_and_goes_on() {
    let (_dir, project, _) = project();
    fn refuse(path: &Path) -> AppResult<()> {
        if path.ends_with("node_modules") {
            return Err(AppError::new(ErrorCode::Io, "Couldn't move this."));
        }
        fake_trash(path)
    }
    let cancel = AtomicBool::new(false);
    let artifacts = strings(&["node_modules", "dist"]);
    let results = block_on(clean(&project, &artifacts, &cancel, refuse, &mut || {}));
    assert_eq!(codes(&results), [Some(ErrorCode::Io), None]);
    assert!(project.join("node_modules").exists() && !project.join("dist").exists());
}

#[test]
fn moves_the_real_path_and_refuses_one_that_became_a_link() {
    let (_dir, project, outside) = project();
    fs::create_dir_all(project.join("app").join("target")).unwrap();
    assert_eq!(
        target(&project, "app/target").unwrap(),
        dunce::canonicalize(project.join("app/target")).unwrap()
    );
    // As if `app` became a link to outside after the first check.
    fs::create_dir_all(outside.join("target")).unwrap();
    fs::remove_dir_all(project.join("app")).unwrap();
    link_dir(&outside, &project.join("app"));
    assert_eq!(
        target(&project, "app/target").unwrap_err().code,
        ErrorCode::InvalidInput
    );
    let results = clean_now(&project, &["app/target"]);
    assert_eq!(codes(&results), [Some(ErrorCode::InvalidInput)]);
    assert!(outside.join("target").exists());
}

#[test]
fn keeps_a_folder_too_big_to_measure() {
    let (_dir, project, _) = project();
    let cancel = Arc::new(AtomicBool::new(false));
    let artifacts = strings(&["node_modules", "dist"]);
    // node_modules has 2 entries, dist 1.
    let results = block_on(check(&project, &artifacts, &cancel, 1, &mut || {}));
    assert_eq!(codes(&results), [Some(ErrorCode::Conflict), None]);
    assert!(results[0]
        .error
        .as_ref()
        .unwrap()
        .message
        .contains("2,000,000"));
    assert_eq!(results[1].bytes, Some(3));
}
