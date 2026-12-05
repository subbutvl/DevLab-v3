use super::*;
use std::sync::atomic::AtomicBool;
use tempfile::TempDir;

/// A project with files of known sizes, and a folder next to it that a link can point to.
fn project() -> (TempDir, PathBuf, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let base = dunce::canonicalize(dir.path()).unwrap();
    let project = base.join("app");
    let outside = base.join("outside");
    for (file, size) in [
        ("package.json", 10),
        ("src/main.ts", 20),
        ("node_modules/a/index.js", 300),
        ("node_modules/b/index.js", 400),
        ("dist/app.js", 50),
    ] {
        let path = project.join(file);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, vec![b'x'; size]).unwrap();
    }
    fs::create_dir_all(&outside).unwrap();
    fs::write(outside.join("big.bin"), vec![0; 100_000]).unwrap();
    (dir, project, outside)
}

/// A junction on Windows, because symlinks need extra rights there.
pub(crate) fn link_dir(target: &Path, link: &Path) {
    #[cfg(unix)]
    std::os::unix::fs::symlink(target, link).unwrap();
    #[cfg(windows)]
    assert!(std::process::Command::new("cmd")
        .args(["/C", "mklink", "/J"])
        .arg(link)
        .arg(target)
        .stdout(std::process::Stdio::null())
        .status()
        .unwrap()
        .success());
}

fn run(project: &Path, artifacts: &[&str]) -> AppResult<Measurement> {
    let cancel = AtomicBool::new(false);
    let mut progress = |_| {};
    let mut budget = Budget::new(&cancel, &mut progress);
    let artifacts: Vec<String> = artifacts.iter().map(|a| (*a).to_string()).collect();
    measure(project, &artifacts, &mut budget)
}

#[test]
fn measures_the_project_and_its_build_folders() {
    let (_dir, project, _) = project();
    let result = run(&project, &["node_modules", "dist", "bin"]).unwrap();
    assert_eq!(result.total_bytes, 780);
    assert_eq!(result.files, 5);
    // `bin` doesn't exist, so it's left out.
    assert_eq!(
        result.artifacts,
        [
            ArtifactSize {
                path: "node_modules".into(),
                bytes: 700
            },
            ArtifactSize {
                path: "dist".into(),
                bytes: 50
            },
        ]
    );
    assert!(!result.truncated && !result.cancelled);
    assert_eq!((result.unreadable, result.links), (0, 0));
}

#[test]
fn never_follows_a_link_or_junction() {
    let (_dir, project, outside) = project();
    link_dir(&outside, &project.join("linked"));
    link_dir(&outside, &project.join("node_modules").join("linked"));
    let result = run(&project, &["node_modules"]).unwrap();
    assert_eq!(result.links, 2);
    // The 100 KB file outside isn't counted, also not in the build folder.
    assert!(result.total_bytes < 1_000, "{result:?}");
    assert!(result.artifacts[0].bytes < 1_000, "{result:?}");
    assert_eq!(result.files, 5);
}

#[test]
fn a_build_folder_has_to_be_a_real_folder_inside_the_project() {
    let (_dir, project, outside) = project();
    link_dir(&outside, &project.join("target"));
    // A link to a folder that is in the project is still a link.
    link_dir(&project.join("dist"), &project.join("alias"));
    for bad in [
        "alias",
        // Inside the project, but only plain names are allowed.
        "src/../dist",
        "../outside",
        "node_modules/../../outside",
        "./dist",
        "",
        "target",
        "package.json",
    ] {
        let error = run(&project, &[bad]).unwrap_err();
        assert_eq!(
            error.message, "This build folder isn't inside its project.",
            "{bad}"
        );
    }
    let absolute = outside.display().to_string();
    assert!(run(&project, &[absolute.as_str()]).is_err());
}

#[test]
fn a_project_has_to_be_a_real_folder() {
    let (_dir, project, outside) = project();
    let link = project.parent().unwrap().join("link");
    link_dir(&outside, &link);
    assert!(run(&link, &[]).is_err());
    assert!(run(&project.join("package.json"), &[]).is_err());
}

#[test]
fn stops_at_the_limit_and_when_cancelled() {
    let (_dir, project, _) = project();
    let cancel = AtomicBool::new(false);
    let mut seen = 0;
    let mut progress = |count| seen = count;
    let mut budget = Budget::new(&cancel, &mut progress);
    budget.entries_left = 3;
    let result = measure(&project, &[], &mut budget).unwrap();
    assert!(result.truncated && !result.cancelled);
    assert!(result.total_bytes < 780);
    assert_eq!(seen, 0);

    let cancel = AtomicBool::new(true);
    let mut progress = |_| {};
    let mut budget = Budget::new(&cancel, &mut progress);
    let result = measure(&project, &[], &mut budget).unwrap();
    assert!(result.cancelled);
    assert_eq!(result.total_bytes, 0);
}

#[test]
fn a_folder_inside_a_build_folder_is_counted_once() {
    let (_dir, project, _) = project();
    let result = run(&project, &["node_modules", "node_modules/a"]).unwrap();
    assert_eq!(result.artifacts[0].bytes, 700);
    // It's already part of `node_modules`.
    assert_eq!(result.artifacts[1].bytes, 0);
    assert_eq!(result.total_bytes, 780);
}

#[test]
fn a_build_folder_behind_a_link_is_refused() {
    let (_dir, project, outside) = project();
    fs::create_dir_all(outside.join("inner")).unwrap();
    link_dir(&outside, &project.join("via"));
    let error = run(&project, &["via/inner"]).unwrap_err();
    assert_eq!(error.message, "This build folder isn't inside its project.");
}
