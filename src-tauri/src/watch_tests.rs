use super::*;
use std::fs;
use std::process::Command;
use std::sync::mpsc::channel;
use tempfile::TempDir;

/// Long enough for a slow CI machine.
const LONG: Duration = Duration::from_secs(20);
/// Longer than it takes to report a change.
const NOTHING: Duration = Duration::from_secs(4);

struct Project {
    _dir: TempDir,
    path: PathBuf,
}

impl Project {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let path = dunce::canonicalize(dir.path()).unwrap().join("app");
        fs::create_dir(&path).unwrap();
        Self { _dir: dir, path }
    }

    fn with_git() -> Self {
        let project = Self::new();
        project.git(&["init", "-q"]);
        project.write(".gitignore", "out/\n*.log\n");
        project.write("a.txt", "one");
        project.git(&["add", "-A"]);
        project
    }

    fn git(&self, args: &[&str]) {
        let status = Command::new("git")
            .arg("-C")
            .arg(&self.path)
            .args(args)
            .status();
        assert!(status.unwrap().success(), "git {args:?}");
    }

    fn write(&self, name: &str, text: &str) {
        let file = self.path.join(name);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, text).unwrap();
    }

    /// Starts watching. The receiver gets a message for each report.
    fn watch(&self, watching: &Watching, name: &str) -> Receiver<()> {
        let (sender, receiver) = channel();
        let skip = SkipDirs::new(&["node_modules".to_string()]).unwrap();
        let report = move || {
            let _ = sender.send(());
        };
        watching
            .start(name.to_string(), &self.path, skip, report)
            .unwrap();
        // macOS can still report what happened just before. Nothing else does.
        while receiver.recv_timeout(Duration::from_secs(3)).is_ok() {}
        receiver
    }
}

fn reported(receiver: &Receiver<()>) -> bool {
    receiver.recv_timeout(LONG).is_ok()
}

fn quiet(receiver: &Receiver<()>) -> bool {
    receiver.recv_timeout(NOTHING).is_err()
}

#[test]
fn reports_new_changed_and_deleted_files() {
    let project = Project::new();
    project.write("src/a.txt", "one");
    let watching = Watching::default();
    let receiver = project.watch(&watching, "app");
    project.write("src/a.txt", "two");
    assert!(reported(&receiver));
    project.write("src/new/b.txt", "x");
    assert!(reported(&receiver));
    fs::remove_file(project.path.join("src/a.txt")).unwrap();
    assert!(reported(&receiver));
}

#[test]
fn many_changes_are_one_or_two_reports() {
    let project = Project::new();
    let watching = Watching::default();
    let receiver = project.watch(&watching, "app");
    for index in 0..300 {
        project.write(&format!("f{index}.txt"), "x");
    }
    assert!(reported(&receiver));
    std::thread::sleep(NOTHING);
    assert!(receiver.try_iter().count() <= 1);
}

#[test]
fn build_folders_and_ignored_files_dont_count() {
    let project = Project::with_git();
    project.write("out/first.js", "x");
    project.write("node_modules/first.js", "x");
    let watching = Watching::default();
    let receiver = project.watch(&watching, "app");
    project.write("node_modules/lib/index.js", "x");
    project.write("out/bundle.js", "x");
    project.write("debug.log", "x");
    assert!(quiet(&receiver));
    project.write("a.txt", "two");
    assert!(reported(&receiver));
}

#[test]
fn git_commands_count_but_reading_doesnt() {
    let project = Project::with_git();
    let watching = Watching::default();
    let receiver = project.watch(&watching, "app");
    let read = || {
        tauri::async_runtime::block_on(crate::git::changes::read(&project.path)).unwrap();
        tauri::async_runtime::block_on(crate::git::repo_info(&project.path, LONG)).unwrap();
        fs::read_to_string(project.path.join("a.txt")).unwrap();
    };
    // Otherwise, each refresh would cause the next one.
    read();
    assert!(quiet(&receiver));
    project.git(&["reset", "-q"]);
    assert!(reported(&receiver));
    read();
    assert!(quiet(&receiver));
}

#[test]
fn watches_one_project_until_its_stopped() {
    let (first, second) = (Project::new(), Project::new());
    let watching = Watching::default();
    let from_first = first.watch(&watching, "first");
    let from_second = second.watch(&watching, "second");
    first.write("a.txt", "x");
    assert!(quiet(&from_first));

    watching.stop("first"); // not watched any more, so this changes nothing
    second.write("a.txt", "x");
    assert!(reported(&from_second));
    watching.stop("second");
    second.write("b.txt", "x");
    assert!(quiet(&from_second));
}

/// Watching must not get in the way of other programs.
#[test]
fn a_watched_project_can_be_renamed_and_deleted() {
    let project = Project::new();
    project.write("src/a.txt", "x");
    let watching = Watching::default();
    let _receiver = project.watch(&watching, "app");
    fs::rename(project.path.join("src"), project.path.join("lib")).unwrap();
    fs::remove_dir_all(project.path.join("lib")).unwrap();
    let moved = project.path.with_file_name("moved");
    fs::rename(&project.path, &moved).unwrap();
    fs::remove_dir_all(&moved).unwrap();
    watching.stop_all();
}

#[test]
fn a_missing_folder_cant_be_watched() {
    let project = Project::new();
    let skip = SkipDirs::new(&[]).unwrap();
    let missing = project.path.join("gone");
    let result = Watching::default().start("x".into(), &missing, skip, || {});
    assert_eq!(result.unwrap_err().code, ErrorCode::Io);
}

#[test]
fn decides_which_paths_matter() {
    let base = PathBuf::from(if cfg!(windows) { r"C:\app" } else { "/app" });
    let skip = SkipDirs::new(&["*.egg-info".to_string(), "dist".to_string()]).unwrap();
    let at = |path: &str, exists| change_at(&base.join(path), &base, &skip, exists);
    let file = |path: &str| Some(Change::File(path.to_string()));

    assert_eq!(at("src/a b.ts", false), file("src/a b.ts"));
    assert_eq!(at(".env", false), file(".env"));
    assert_eq!(at(".github/ci.yml", false), file(".github/ci.yml"));
    for skipped in ["dist", "dist/a.js", "pkg/DIST/a.js", "x.egg-info/a"] {
        assert_eq!(at(skipped, true), None, "{skipped}");
    }
    for state in [
        ".git/HEAD",
        ".git/index",
        ".git/refs/heads/a/b",
        ".GIT/MERGE_HEAD",
    ] {
        assert_eq!(at(state, false), Some(Change::Certain), "{state}");
    }
    for other in [
        ".git/objects/ab/cd",
        ".git/index.lock",
        ".git/logs/HEAD",
        ".git",
    ] {
        assert_eq!(at(other, false), None, "{other}");
    }
    assert_eq!(at(".git", true), Some(Change::Certain));
    assert_eq!(change_at(&base, &base, &skip, false), None);
    assert_eq!(change_at(&base, &base, &skip, true), Some(Change::Certain));
}

#[test]
fn large_batches_always_count() {
    let (sender, receiver) = channel();
    for index in 0..MAX_PATHS + 10 {
        sender.send(Change::File(format!("f{index}"))).unwrap();
    }
    assert_eq!(next_batch(&receiver), Some(vec![Change::Certain]));
    sender.send(Change::File("a".into())).unwrap();
    sender.send(Change::File("a".into())).unwrap();
    assert_eq!(next_batch(&receiver), Some(vec![Change::File("a".into())]));
    drop(sender);
    assert_eq!(next_batch(&receiver), None);
}
