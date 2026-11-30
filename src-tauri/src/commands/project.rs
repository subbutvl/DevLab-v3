//! Commands for one project: `project_locate`, `project_inspect` and
//! `activity_newest_mtime`.

use super::{blocking, project_dir};
use crate::activity;
use crate::error::{AppError, AppResult};
use crate::scanner::{self, Inspection, Matcher, ScanOptions, SkipDirs};
use crate::security::roots::{Location, RootsStore};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

/// "Locate…" for a project whose folder moved. Opens the native folder picker and returns
/// the chosen folder, which must be inside a scan root. Returns `None` if the user cancels.
/// Async, so the picker doesn't block the main thread.
#[tauri::command]
pub async fn project_locate(
    app: AppHandle,
    roots: State<'_, RootsStore>,
) -> AppResult<Option<Location>> {
    let picked = app
        .dialog()
        .file()
        .set_title("Choose the project's folder")
        .blocking_pick_folder();
    let Some(picked) = picked else {
        return Ok(None);
    };
    let folder = picked.into_path().map_err(|e| {
        AppError::invalid_input("Couldn't use that folder.").with_detail(e.to_string())
    })?;
    roots.locate(&folder).map(Some)
}

/// What `scan_roots` reports for a project, for one known folder ("Refresh").
#[tauri::command]
pub async fn project_inspect(
    roots: State<'_, RootsStore>,
    path: String,
    markers: Vec<String>,
    skip_dirs: Vec<String>,
) -> AppResult<Inspection> {
    let dir = project_dir(&path, &roots.allowed_paths()?)?;
    let matcher = Matcher::new(&ScanOptions {
        max_depth: 0, // only the project itself
        markers,
        skip_dirs,
    })?;
    blocking(move || scanner::inspect(&dir, &matcher)).await
}

/// Newest file time in a project in milliseconds since the Unix epoch, or null if it has
/// no files. Looks at up to `limit` files.
#[tauri::command]
pub async fn activity_newest_mtime(
    roots: State<'_, RootsStore>,
    path: String,
    skip_dirs: Vec<String>,
    limit: usize,
) -> AppResult<Option<u64>> {
    if limit == 0 || limit > activity::MAX_FILES {
        return Err(AppError::invalid_input(format!(
            "The limit must be between 1 and {}.",
            activity::MAX_FILES
        )));
    }
    let dir = project_dir(&path, &roots.allowed_paths()?)?;
    let skip = SkipDirs::new(&skip_dirs)?;
    blocking(move || Ok(activity::newest_mtime(&dir, &skip, limit))).await
}
