//! Cleaning up build folders (SPEC-phase-7.md §5). A folder only moves to the Recycle Bin or
//! Trash after it was checked again: a real folder inside its project, reached without a
//! link (§1.1, §1.2), with no file that git tracks. Nothing is deleted for good (§1.3).

use crate::error::{AppError, AppResult, ErrorCode};
use crate::git;
use crate::health::{self, Budget};
use crate::security::paths;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

/// For asking git about one folder.
const GIT_TIMEOUT: Duration = Duration::from_secs(30);

/// Moves a folder to the trash; [`crate::trash::move_to_trash`] outside tests.
pub type Trash = fn(&Path) -> AppResult<()>;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderResult {
    /// As the webview sent it.
    pub path: String,
    /// Its size when checked. None after moving it, or when it stays.
    pub bytes: Option<u64>,
    /// Why it stays.
    pub error: Option<AppError>,
}

/// What DevLab knows about the project's repository.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Repository {
    None,
    /// The project folder is the repository's top folder.
    Top,
    /// In a larger repository, which DevLab doesn't read.
    Inside,
}

fn repository(project: &Path) -> Repository {
    let has_own = !std::fs::symlink_metadata(project.join(".git"))
        .is_err_and(|error| error.kind() == std::io::ErrorKind::NotFound);
    if has_own {
        Repository::Top
    } else if git::in_repository(project) {
        Repository::Inside
    } else {
        Repository::None
    }
}

fn stays(message: &str) -> AppError {
    AppError::new(ErrorCode::Conflict, message)
}

/// The folder, if it may move now. `project` must be canonical and allowed.
async fn may_move(project: &Path, artifact: &str) -> AppResult<PathBuf> {
    let path = health::build_folder(project, artifact)?
        .ok_or_else(|| AppError::new(ErrorCode::NotFound, "It's gone already."))?;
    match repository(project) {
        Repository::None => {}
        Repository::Inside => {
            return Err(stays(
                "The project is inside a larger git repository, so DevLab can't tell whether git tracks files in it.",
            ))
        }
        Repository::Top => {
            let tracked = git::tracks_any(project, artifact, GIT_TIMEOUT)
                .await
                .map_err(|error| {
                    stays("Couldn't ask git whether it tracks files in it.")
                        .with_detail(error.message)
                })?;
            if tracked {
                return Err(stays("Git tracks files in it, so it's more than build output."));
            }
        }
    }
    Ok(path)
}

/// The real path of a build folder, checked again right before it moves: the check can wait
/// for git, and meanwhile a folder on the way could have become a link. Moving the canonical
/// path means no link on the way is followed.
pub fn target(project: &Path, artifact: &str) -> AppResult<PathBuf> {
    let path = health::build_folder(project, artifact)?
        .ok_or_else(|| AppError::new(ErrorCode::NotFound, "It's gone already."))?;
    let real = paths::resolve(&path)?;
    if real == project || !paths::is_within(&real, project) {
        return Err(
            AppError::invalid_input("This build folder isn't inside its project.")
                .with_detail(artifact.to_string()),
        );
    }
    Ok(real)
}

/// Checks each folder and measures it again, each with up to `limit` entries. Changes
/// nothing. Stops when cancelled, and leaves the rest out.
pub async fn check(
    project: &Path,
    artifacts: &[String],
    cancel: &Arc<AtomicBool>,
    limit: u64,
    on_folder: &mut (dyn FnMut() + Send),
) -> Vec<FolderResult> {
    let mut results = Vec::new();
    for artifact in artifacts {
        if cancel.load(Ordering::Relaxed) {
            break;
        }
        let result = match may_move(project, artifact).await {
            Ok(path) => {
                let flag = Arc::clone(cancel);
                let measured = tauri::async_runtime::spawn_blocking(move || {
                    let mut ignore = |_| {};
                    let mut budget = Budget::new(&flag, &mut ignore);
                    budget.entries_left = limit;
                    health::measure_folder(&path, &mut budget)
                })
                .await;
                match measured {
                    Ok(measurement) if measurement.cancelled => break,
                    // Its size would be too small, and the confirmation would say so.
                    Ok(measurement) if measurement.truncated => FolderResult {
                        path: artifact.clone(),
                        bytes: None,
                        error: Some(stays(
                            "It has more than 2,000,000 files and folders, so DevLab can't tell how much space it takes.",
                        )),
                    },
                    Ok(measurement) => FolderResult {
                        path: artifact.clone(),
                        bytes: Some(measurement.total_bytes),
                        error: None,
                    },
                    Err(error) => failed(artifact, &error.to_string()),
                }
            }
            Err(error) => FolderResult {
                path: artifact.clone(),
                bytes: None,
                error: Some(error),
            },
        };
        results.push(result);
        on_folder();
    }
    results
}

/// Checks each folder again and moves it to the trash. One that stays doesn't stop the
/// others. Stops before the next folder when cancelled, and leaves the rest out.
pub async fn clean(
    project: &Path,
    artifacts: &[String],
    cancel: &AtomicBool,
    trash: Trash,
    on_folder: &mut (dyn FnMut() + Send),
) -> Vec<FolderResult> {
    let mut results = Vec::new();
    for artifact in artifacts {
        if cancel.load(Ordering::Relaxed) {
            break;
        }
        let moved = match may_move(project, artifact).await {
            Ok(_) => {
                let (project, artifact) = (project.to_path_buf(), artifact.clone());
                tauri::async_runtime::spawn_blocking(move || trash(&target(&project, &artifact)?))
                    .await
                    .unwrap_or_else(|error| {
                        Err(
                            AppError::new(ErrorCode::Io, "The move stopped unexpectedly.")
                                .with_detail(error.to_string()),
                        )
                    })
            }
            Err(error) => Err(error),
        };
        results.push(FolderResult {
            path: artifact.clone(),
            bytes: None,
            error: moved.err(),
        });
        on_folder();
    }
    results
}

fn failed(artifact: &str, detail: &str) -> FolderResult {
    FolderResult {
        path: artifact.to_string(),
        bytes: None,
        error: Some(
            AppError::new(ErrorCode::Io, "Measuring stopped unexpectedly.").with_detail(detail),
        ),
    }
}

#[cfg(test)]
#[path = "cleanup_tests.rs"]
mod tests;
