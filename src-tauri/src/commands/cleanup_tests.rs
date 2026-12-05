use super::*;
use crate::error::{AppError, ErrorCode};
use std::fs;
use std::path::Path;
use tauri::async_runtime::block_on;

fn request(path: PathBuf, artifacts: &[&str]) -> MeasureRequest {
    MeasureRequest {
        path: path.display().to_string(),
        artifacts: artifacts.iter().map(|a| (*a).to_string()).collect(),
    }
}

fn fake_trash(path: &Path) -> AppResult<()> {
    fs::rename(path, path.with_extension("moved"))
        .map_err(|error| AppError::io("Couldn't move it.", &error))
}

#[test]
fn only_cleans_projects_inside_the_roots_and_reports_progress() {
    let dir = tempfile::tempdir().unwrap();
    let base = dunce::canonicalize(dir.path()).unwrap();
    let root = base.join("root");
    for folder in [root.join("a/dist"), base.join("outside/dist")] {
        fs::create_dir_all(folder).unwrap();
    }
    let requests = [
        request(base.join("outside"), &["dist"]),
        request(root.join("..").join("outside"), &["dist"]),
        request(root.join("a"), &["dist", "gone"]),
    ];
    let cancel = Arc::new(AtomicBool::new(false));
    let mut seen = Vec::new();
    let results = block_on(run(
        &requests,
        std::slice::from_ref(&root),
        &cancel,
        Action::Move(fake_trash),
        &mut |done| seen.push(done),
    ));
    let errors: Vec<_> = results
        .iter()
        .map(|r| r.error.as_ref().map(|e| e.code))
        .collect();
    assert_eq!(
        errors,
        [
            Some(ErrorCode::NotAllowed),
            Some(ErrorCode::NotAllowed),
            None
        ]
    );
    let folders: Vec<_> = results[2]
        .folders
        .iter()
        .map(|f| f.error.as_ref().map(|e| e.code))
        .collect();
    assert_eq!(folders, [None, Some(ErrorCode::NotFound)]);
    assert_eq!(seen, [1, 2, 3, 4]);
    assert!(base.join("outside/dist").exists());
    assert!(root.join("a/dist.moved").exists());
    // The paths come back as they were sent.
    assert_eq!(results[1].path, requests[1].path);
}

#[test]
fn checking_changes_nothing_and_stops_when_cancelled() {
    let dir = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(dir.path()).unwrap();
    fs::create_dir_all(root.join("a/dist")).unwrap();
    fs::write(root.join("a/dist/app.js"), "1234").unwrap();
    let requests = [
        request(root.join("a"), &["dist"]),
        request(root.join("a"), &["dist"]),
    ];
    let cancel = Arc::new(AtomicBool::new(false));
    let flag = Arc::clone(&cancel);
    let results = block_on(run(
        &requests,
        std::slice::from_ref(&root),
        &cancel,
        Action::Check,
        &mut |_| flag.store(true, Ordering::Relaxed),
    ));
    assert_eq!(results.len(), 1);
    assert_eq!(results[0].folders[0].bytes, Some(4));
    assert!(root.join("a/dist/app.js").exists());
}
