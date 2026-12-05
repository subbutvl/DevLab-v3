//! `health_clean_check` / `health_clean` (SPEC-phase-7.md §5). Both report
//! `health://clean-progress` and stop before the next folder when `health_cancel` is called
//! with their id. Only `health_clean` changes anything: it moves folders to the trash.

use super::health::{check, MeasureRegistry, MeasureRequest};
use super::project_dir;
use crate::cleanup::{self, FolderResult, Trash};
use crate::error::AppResult;
use crate::security::roots::RootsStore;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};

pub const PROGRESS_EVENT: &str = "health://clean-progress";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFolders {
    /// As the webview sent it.
    pub path: String,
    /// Why none of its folders were checked or moved.
    pub error: Option<crate::error::AppError>,
    /// In the order they were sent. Those after a cancel are missing.
    pub folders: Vec<FolderResult>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanProgress {
    pub clean_id: String,
    /// Folders done so far, out of `total`.
    pub done: usize,
    pub total: usize,
}

/// What to do with each folder.
#[derive(Clone, Copy)]
pub enum Action {
    Check,
    Move(Trash),
}

/// Does `action` for each project's folders, in order. A project outside the roots gets an
/// error, and the others still go on. Stops when cancelled, and leaves the rest out.
pub async fn run(
    requests: &[MeasureRequest],
    roots: &[PathBuf],
    cancel: &Arc<AtomicBool>,
    action: Action,
    progress: &mut (dyn FnMut(usize) + Send),
) -> Vec<ProjectFolders> {
    let mut results = Vec::new();
    let mut done = 0;
    for request in requests {
        if cancel.load(Ordering::Relaxed) {
            break;
        }
        let dir = match project_dir(&request.path, roots) {
            Ok(dir) => dir,
            Err(error) => {
                done += request.artifacts.len();
                progress(done);
                results.push(ProjectFolders {
                    path: request.path.clone(),
                    error: Some(error),
                    folders: Vec::new(),
                });
                continue;
            }
        };
        let mut on_folder = || {
            done += 1;
            progress(done);
        };
        let folders = match action {
            Action::Check => {
                let limit = crate::health::MAX_ENTRIES;
                cleanup::check(&dir, &request.artifacts, cancel, limit, &mut on_folder).await
            }
            Action::Move(trash) => {
                cleanup::clean(&dir, &request.artifacts, cancel, trash, &mut on_folder).await
            }
        };
        results.push(ProjectFolders {
            path: request.path.clone(),
            error: None,
            folders,
        });
    }
    results
}

async fn start(
    app: AppHandle,
    store: State<'_, RootsStore>,
    registry: State<'_, MeasureRegistry>,
    clean_id: String,
    projects: Vec<MeasureRequest>,
    action: Action,
) -> AppResult<Vec<ProjectFolders>> {
    check(&clean_id, &projects)?;
    let roots = store.allowed_paths()?;
    let cancel = registry.start(&clean_id)?;
    let total = projects.iter().map(|p| p.artifacts.len()).sum();
    let mut progress = |done| {
        let event = CleanProgress {
            clean_id: clean_id.clone(),
            done,
            total,
        };
        if let Err(error) = app.emit(PROGRESS_EVENT, event) {
            eprintln!("failed to emit cleanup progress: {error}");
        }
    };
    let results = run(&projects, &roots, &cancel, action, &mut progress).await;
    registry.finish(&clean_id);
    Ok(results)
}

/// Checks the folders and measures them again, for the confirmation. Changes nothing.
#[tauri::command]
pub async fn health_clean_check(
    app: AppHandle,
    store: State<'_, RootsStore>,
    registry: State<'_, MeasureRegistry>,
    clean_id: String,
    projects: Vec<MeasureRequest>,
) -> AppResult<Vec<ProjectFolders>> {
    start(app, store, registry, clean_id, projects, Action::Check).await
}

/// Moves the folders to the Recycle Bin or Trash, each after checking it again. Only after
/// the user confirmed the list.
#[tauri::command]
pub async fn health_clean(
    app: AppHandle,
    store: State<'_, RootsStore>,
    registry: State<'_, MeasureRegistry>,
    clean_id: String,
    projects: Vec<MeasureRequest>,
) -> AppResult<Vec<ProjectFolders>> {
    let action = Action::Move(crate::trash::move_to_trash);
    start(app, store, registry, clean_id, projects, action).await
}

#[cfg(test)]
#[path = "cleanup_tests.rs"]
mod tests;
