//! File-based activity (docs/ARCHITECTURE.md → Activity and status).

use crate::scanner::{mtime_ms, read_entries, SkipDirs};
use crate::security::paths;
use std::collections::VecDeque;
use std::path::Path;
use std::time::{Duration, Instant};

/// Files looked at in one walk.
pub const MAX_FILES: usize = 5_000;
/// Keeps slow drives and huge folder trees from holding up a refresh.
const MAX_DIRS: usize = 5_000;
const MAX_TIME: Duration = Duration::from_secs(5);
/// Changed paths looked at in one repository.
const MAX_CHANGED_PATHS: usize = 500;

/// Newest file modification time below `dir`, or None if it has no files. Folders close to
/// the top come first, so the limits cut off the deepest ones. Never follows links.
/// `dir` must be canonical and allowed.
pub fn newest_mtime(dir: &Path, skip: &SkipDirs, max_files: usize) -> Option<u64> {
    let started = Instant::now();
    let mut newest = None;
    let mut files = 0;
    let mut dirs = 0;
    let mut queue = VecDeque::from([dir.to_path_buf()]);

    while let Some(current) = queue.pop_front() {
        dirs += 1;
        if dirs > MAX_DIRS || started.elapsed() > MAX_TIME {
            break;
        }
        let Ok(entries) = read_entries(&current) else {
            continue; // permission denied etc.
        };
        for entry in entries {
            if entry.is_file {
                if files >= max_files {
                    return newest;
                }
                files += 1;
                newest = newest.max(mtime_ms(&entry.path));
            } else if entry.is_dir && !skip.skips(&entry.name) {
                queue.push_back(entry.path);
            }
        }
    }
    newest
}

/// Newest modification time of the paths `git status` reported. Untracked folders are
/// walked. Deleted files don't count, and neither do paths that lead out of the project
/// through a link.
pub fn newest_change(project: &Path, changed: &[String], skip: &SkipDirs) -> Option<u64> {
    let started = Instant::now();
    let roots = [project.to_path_buf()];
    changed
        .iter()
        .take(MAX_CHANGED_PATHS)
        .take_while(|_| started.elapsed() < MAX_TIME)
        .filter_map(|relative| {
            let path = paths::ensure_allowed(&project.join(relative), &roots).ok()?;
            if path.is_dir() {
                newest_mtime(&path, skip, MAX_CHANGED_PATHS)
            } else {
                mtime_ms(&path)
            }
        })
        .max()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs::{self, File};
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};
    use tempfile::TempDir;

    fn setup() -> (TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let project = dunce::canonicalize(dir.path()).unwrap().join("project");
        fs::create_dir(&project).unwrap();
        (dir, project)
    }

    /// Creates a file last changed `seconds` after 1970.
    fn file(base: &Path, name: &str, seconds: u64) {
        let path = base.join(name);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, "x").unwrap();
        let time: SystemTime = UNIX_EPOCH + Duration::from_secs(seconds);
        File::options()
            .write(true)
            .open(&path)
            .unwrap()
            .set_modified(time)
            .unwrap();
    }

    fn skip(names: &[&str]) -> SkipDirs {
        let names: Vec<String> = names.iter().map(ToString::to_string).collect();
        SkipDirs::new(&names).unwrap()
    }

    #[test]
    fn finds_the_newest_file_and_skips_generated_and_hidden_folders() {
        let (_dir, project) = setup();
        file(&project, "readme.md", 1_000);
        file(&project, "src/deep/er/main.rs", 5_000);
        file(&project, "node_modules/x/index.js", 9_000);
        file(&project, ".cache/data", 9_000);
        file(&project, "Generated/out.txt", 9_000);
        assert_eq!(
            newest_mtime(&project, &skip(&["generated"]), MAX_FILES),
            Some(5_000_000)
        );
    }

    #[test]
    fn returns_nothing_without_files() {
        let (_dir, project) = setup();
        fs::create_dir(project.join("empty")).unwrap();
        assert_eq!(newest_mtime(&project, &skip(&[]), MAX_FILES), None);
    }

    #[test]
    fn looks_at_the_top_folders_first_and_stops_at_the_limit() {
        let (_dir, project) = setup();
        file(&project, "a/deep/new.txt", 9_000);
        file(&project, "z.txt", 1_000);
        assert_eq!(newest_mtime(&project, &skip(&[]), 1), Some(1_000_000));
        assert_eq!(newest_mtime(&project, &skip(&[]), 2), Some(9_000_000));
    }

    #[test]
    fn newest_change_covers_files_and_new_folders_but_not_deleted_files() {
        let (_dir, project) = setup();
        file(&project, "a.txt", 2_000);
        file(&project, "new/inside/b.txt", 3_000);
        file(&project, "unchanged.txt", 9_000);
        let changed = ["a.txt", "new/", "deleted.txt"].map(String::from);
        assert_eq!(
            newest_change(&project, &changed, &skip(&[])),
            Some(3_000_000)
        );
        assert_eq!(
            newest_change(&project, &["deleted.txt".into()], &skip(&[])),
            None
        );
    }

    #[test]
    fn newest_change_stays_inside_the_project() {
        let (dir, project) = setup();
        let base = dunce::canonicalize(dir.path()).unwrap();
        file(&base, "outside/secret.txt", 9_000);

        #[cfg(unix)]
        std::os::unix::fs::symlink(base.join("outside"), project.join("link")).unwrap();
        #[cfg(windows)]
        assert!(std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(project.join("link"))
            .arg(base.join("outside"))
            .stdout(std::process::Stdio::null())
            .status()
            .unwrap()
            .success());

        for path in ["../outside/secret.txt", "link/secret.txt", "link/"] {
            assert_eq!(
                newest_change(&project, &[path.into()], &skip(&[])),
                None,
                "{path}"
            );
        }
        assert_eq!(newest_mtime(&project, &skip(&[]), MAX_FILES), None);
    }
}
