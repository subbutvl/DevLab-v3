//! Archiving (ADR-0016, SPEC-phase-7.md §8). The archive folder is only chosen in a native
//! picker. `archive_check` changes nothing; `archive_run` checks everything again, then moves
//! or zips the project, and reports `archive://progress`. `health_cancel` stops zipping until
//! the zip is checked.

use super::health::MeasureRegistry;
use super::{blocking, project_dir};
use crate::archive::{self, ArchiveStore, Kind, Plan, Step};
use crate::error::{AppError, AppResult, ErrorCode};
use crate::security::roots::RootsStore;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;

pub const PROGRESS_EVENT: &str = "archive://progress";
const MAX_ARTIFACTS: usize = 10_000;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveRequest {
    pub path: String,
    pub kind: Kind,
    /// Relative to the project, such as `node_modules`.
    pub artifacts: Vec<String>,
    pub include_build_folders: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveProgress {
    pub archive_id: String,
    pub step: Step,
    pub done_bytes: u64,
    pub total_bytes: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Archived {
    /// The new folder or the zip.
    pub path: PathBuf,
    /// The scan root of a moved project. Null for a zip.
    pub root_id: Option<String>,
}

/// The archive folder, if one was chosen and it's still allowed.
#[tauri::command]
pub fn archive_folder_get(
    store: State<'_, ArchiveStore>,
    roots: State<'_, RootsStore>,
) -> AppResult<Option<PathBuf>> {
    let roots = roots.allowed_paths()?;
    Ok(store
        .get()?
        .and_then(|folder| archive::check_folder(&folder, &roots).ok()))
}

/// Opens the folder picker. Returns `None` if the user cancels.
#[tauri::command]
pub async fn archive_folder_choose(
    app: AppHandle,
    store: State<'_, ArchiveStore>,
    roots: State<'_, RootsStore>,
) -> AppResult<Option<PathBuf>> {
    let picked = app
        .dialog()
        .file()
        .set_title("Choose the archive folder")
        .blocking_pick_folder();
    let Some(picked) = picked else {
        return Ok(None);
    };
    let folder = picked.into_path().map_err(|e| {
        AppError::invalid_input("Couldn't use that folder.").with_detail(e.to_string())
    })?;
    let folder = archive::check_folder(&folder, &roots.allowed_paths()?)?;
    store.set(Some(folder.clone()))?;
    Ok(Some(folder))
}

fn validate(request: &ArchiveRequest) -> AppResult<()> {
    if request.artifacts.len() > MAX_ARTIFACTS {
        return Err(AppError::invalid_input("Too many build folders."));
    }
    Ok(())
}

/// Everything checked from the start: the project, the archive folder and the plan.
fn prepare(
    app: &AppHandle,
    request: &ArchiveRequest,
    cancel: &AtomicBool,
) -> AppResult<(PathBuf, Plan)> {
    validate(request)?;
    let roots = app.state::<RootsStore>().allowed_paths()?;
    let project = project_dir(&request.path, &roots)?;
    let folder = app
        .state::<ArchiveStore>()
        .get()?
        .ok_or_else(|| AppError::invalid_input("Choose an archive folder first."))?;
    let folder = archive::check_folder(&folder, &roots)?;
    let plan = archive::plan(
        &project,
        &folder,
        &roots,
        request.kind,
        &request.artifacts,
        request.include_build_folders,
        cancel,
    )?;
    Ok((project, plan))
}

/// What archiving would do. Nothing is changed.
#[tauri::command]
pub async fn archive_check(app: AppHandle, request: ArchiveRequest) -> AppResult<Plan> {
    blocking(move || prepare(&app, &request, &AtomicBool::new(false)).map(|(_, plan)| plan)).await
}

/// Archives the project. `destination` is the one `archive_check` returned and the user
/// confirmed; if it changed since, nothing happens.
#[tauri::command]
pub async fn archive_run(
    app: AppHandle,
    registry: State<'_, MeasureRegistry>,
    archive_id: String,
    request: ArchiveRequest,
    destination: PathBuf,
) -> AppResult<Archived> {
    let cancel = registry.start(&archive_id)?;
    let result = run(
        app.clone(),
        archive_id.clone(),
        request,
        destination,
        Arc::clone(&cancel),
    )
    .await;
    registry.finish(&archive_id);
    result
}

async fn run(
    app: AppHandle,
    archive_id: String,
    request: ArchiveRequest,
    destination: PathBuf,
    cancel: Arc<AtomicBool>,
) -> AppResult<Archived> {
    blocking(move || {
        let (project, plan) = prepare(&app, &request, &cancel)?;
        if plan.destination != destination {
            return Err(AppError::new(
                ErrorCode::Conflict,
                "The archive folder changed since it was checked. Check again.",
            ));
        }
        match plan.kind {
            Kind::Move => {
                archive::move_project(&project, &plan.destination)?;
                let root_id = app
                    .state::<RootsStore>()
                    .locate(&plan.destination)
                    .ok()
                    .map(|location| location.root_id);
                Ok(Archived {
                    path: plan.destination,
                    root_id,
                })
            }
            Kind::Zip => {
                let mut report = |step, done_bytes, total_bytes| {
                    let _ = app.emit(
                        PROGRESS_EVENT,
                        ArchiveProgress {
                            archive_id: archive_id.clone(),
                            step,
                            done_bytes,
                            total_bytes,
                        },
                    );
                };
                archive::zip_project(
                    &project,
                    &plan,
                    &cancel,
                    crate::trash::move_to_trash,
                    &mut report,
                )?;
                Ok(Archived {
                    path: plan.destination,
                    root_id: None,
                })
            }
        }
    })
    .await
}
