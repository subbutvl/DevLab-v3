//! IPC commands. Each is small and specific; every path goes through
//! `security::paths::ensure_allowed` (AGENTS.md → Where code goes).

pub mod archive;
pub mod cleanup;
pub mod context;
pub mod data;
pub mod deps;
pub mod desktop;
pub mod files;
pub mod fs;
pub mod git;
pub mod git_changes;
pub mod git_sync;
pub mod health;
pub mod kits;
pub mod launch;
pub mod library;
pub mod links;
pub mod project;
pub mod roots;
pub mod runs;
pub mod scaffold;
pub mod scan;
pub mod tools;

use crate::error::{AppError, AppResult, ErrorCode};
use crate::security::paths::ensure_allowed;
use crate::security::roots::RootsStore;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

/// Runs slow work off the main thread.
async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> AppResult<T> + Send + 'static,
) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|error| {
            AppError::new(ErrorCode::Io, "The action stopped unexpectedly.")
                .with_detail(error.to_string())
        })?
}

/// What the webview sends as the project for the library (ADR-0009 §9). It can't be a
/// project, because those paths are absolute.
pub(crate) const LIBRARY: &str = "library";

/// The folder for commands that also work in the library: git, editors, terminals, and
/// opening a file to read it. Commands that change files must use [`project_dir`].
fn work_dir(app: &AppHandle, project: &str) -> AppResult<PathBuf> {
    if project == LIBRARY {
        return library::folder(app);
    }
    project_dir(project, &app.state::<RootsStore>().allowed_paths()?)
}

/// Checks a project path from the webview. NOT_FOUND means the folder is gone.
fn project_dir(path: &str, roots: &[PathBuf]) -> AppResult<PathBuf> {
    let dir = ensure_allowed(Path::new(path), roots)?;
    match std::fs::metadata(&dir) {
        Ok(metadata) if metadata.is_dir() => Ok(dir),
        Ok(_) => Err(AppError::invalid_input("This path is not a folder.")
            .with_detail(dir.display().to_string())),
        Err(error) => Err(AppError::io("Couldn't open the project folder.", &error)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn project_dir_accepts_only_existing_folders_inside_the_roots() {
        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        let root = base.join("root");
        fs::create_dir_all(root.join("app")).unwrap();
        fs::create_dir_all(base.join("outside")).unwrap();
        fs::write(root.join("file.txt"), "x").unwrap();
        let roots = [root.clone()];
        let check = |path: PathBuf| project_dir(&path.display().to_string(), &roots);

        assert_eq!(check(root.join("app")).unwrap(), root.join("app"));
        for (path, code) in [
            (base.join("outside"), ErrorCode::NotAllowed),
            (root.join("..").join("outside"), ErrorCode::NotAllowed),
            (PathBuf::from("app"), ErrorCode::InvalidInput),
            // Only `work_dir` gives this name a meaning.
            (PathBuf::from(LIBRARY), ErrorCode::InvalidInput),
            (root.join("file.txt"), ErrorCode::InvalidInput),
            (root.join("gone"), ErrorCode::NotFound),
        ] {
            assert_eq!(check(path.clone()).unwrap_err().code, code, "{path:?}");
        }
    }

    #[test]
    fn project_dir_rejects_links_that_leave_the_roots() {
        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        let root = base.join("root");
        fs::create_dir_all(&root).unwrap();
        fs::create_dir_all(base.join("outside")).unwrap();
        let link = root.join("link");

        #[cfg(unix)]
        std::os::unix::fs::symlink(base.join("outside"), &link).unwrap();
        #[cfg(windows)]
        assert!(std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(&link)
            .arg(base.join("outside"))
            .stdout(std::process::Stdio::null())
            .status()
            .unwrap()
            .success());

        let error = project_dir(&link.display().to_string(), &[root]).unwrap_err();
        assert_eq!(error.code, ErrorCode::NotAllowed);
    }
}
