use super::*;
use std::fs;
use std::path::PathBuf;

fn request(path: PathBuf, artifacts: &[&str]) -> MeasureRequest {
    MeasureRequest {
        path: path.display().to_string(),
        artifacts: artifacts.iter().map(|a| (*a).to_string()).collect(),
    }
}

#[test]
fn only_measures_projects_inside_the_roots_and_goes_on_after_an_error() {
    let dir = tempfile::tempdir().unwrap();
    let base = dunce::canonicalize(dir.path()).unwrap();
    let root = base.join("root");
    fs::create_dir_all(root.join("a/dist")).unwrap();
    fs::write(root.join("a/dist/app.js"), "12345").unwrap();
    fs::create_dir_all(base.join("outside")).unwrap();
    fs::write(base.join("outside/secret.bin"), vec![0; 1000]).unwrap();
    let requests = [
        request(base.join("outside"), &[]),
        request(root.join("..").join("outside"), &[]),
        request(root.join("gone"), &[]),
        request(root.join("a"), &["../../outside"]),
        request(root.join("a"), &["dist"]),
    ];
    let cancel = AtomicBool::new(false);
    let results = run(
        &requests,
        std::slice::from_ref(&root),
        &cancel,
        health::MAX_ENTRIES,
        &mut |_, _| {},
    );
    let codes: Vec<_> = results
        .iter()
        .map(|r| r.error.as_ref().map(|e| e.code))
        .collect();
    assert_eq!(
        codes,
        [
            Some(ErrorCode::NotAllowed),
            Some(ErrorCode::NotAllowed),
            Some(ErrorCode::NotFound),
            Some(ErrorCode::InvalidInput),
            None
        ]
    );
    let last = results[4].measurement.as_ref().unwrap();
    assert_eq!((last.total_bytes, last.artifacts[0].bytes), (5, 5));
    // The paths come back as they were sent.
    assert_eq!(results[1].path, requests[1].path);
}

#[test]
fn stops_when_cancelled_and_leaves_the_rest_out() {
    let dir = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(dir.path()).unwrap();
    fs::create_dir_all(root.join("a")).unwrap();
    fs::create_dir_all(root.join("b")).unwrap();
    fs::write(root.join("a/x"), "1").unwrap();
    let cancel = AtomicBool::new(true);
    let requests = [request(root.join("a"), &[]), request(root.join("b"), &[])];
    assert!(run(
        &requests,
        &[root],
        &cancel,
        health::MAX_ENTRIES,
        &mut |_, _| {}
    )
    .is_empty());
}

#[test]
fn the_limit_is_for_each_project_and_the_others_are_still_measured() {
    let dir = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(dir.path()).unwrap();
    for name in ["big", "small"] {
        fs::create_dir_all(root.join(name)).unwrap();
    }
    for i in 0..5 {
        fs::write(root.join("big").join(format!("f{i}")), "1").unwrap();
    }
    fs::write(root.join("small").join("a"), "1").unwrap();
    fs::write(root.join("small").join("b"), "1").unwrap();
    let requests = [
        request(root.join("big"), &[]),
        request(root.join("small"), &[]),
        request(root.join("small"), &[]),
    ];
    let cancel = AtomicBool::new(false);
    let results = run(&requests, &[root], &cancel, 3, &mut |_, _| {});
    let found: Vec<_> = results
        .iter()
        .map(|r| {
            let m = r.measurement.as_ref().unwrap();
            (m.truncated, m.files)
        })
        .collect();
    // The big one stops at the limit; each small one gets the whole limit again.
    assert_eq!(found, [(true, 3), (false, 2), (false, 2)]);
}

#[test]
fn refuses_requests_that_are_too_large() {
    let many: Vec<_> = (0..=MAX_PROJECTS)
        .map(|i| request(PathBuf::from(format!("/p{i}")), &[]))
        .collect();
    assert!(check("id", &many).is_err());
    let folders: Vec<String> = (0..=MAX_ARTIFACTS).map(|i| format!("f{i}")).collect();
    let wide = [MeasureRequest {
        path: "/p".into(),
        artifacts: folders,
    }];
    assert!(check("id", &wide).is_err());
    assert!(check("", &[]).is_err());
    assert!(check(&"x".repeat(65), &[]).is_err());
    assert!(check("id", &[]).is_ok());
}

#[test]
fn only_one_measurement_with_the_same_id() {
    let registry = MeasureRegistry::default();
    let flag = registry.start("m").unwrap();
    assert!(registry.start("m").is_err());
    assert!(registry.cancel("m").unwrap());
    assert!(flag.load(Ordering::Relaxed));
    registry.finish("m");
    assert!(!registry.cancel("m").unwrap());
}
