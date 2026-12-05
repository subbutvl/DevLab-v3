//! `health_measure` / `health_cancel` (SPEC-phase-7.md §4). Measures projects on a blocking
//! thread, reports `health://progress` and stops early when cancelled. Nothing is changed.

use super::project_dir;
use crate::error::{AppError, AppResult, ErrorCode};
use crate::health::{self, Budget, Measurement};
use crate::security::roots::RootsStore;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, State};

pub const PROGRESS_EVENT: &str = "health://progress";
const MAX_ID_LEN: usize = 64;
const MAX_PROJECTS: usize = 5_000;
/// Build folders of all projects of one request together. A monorepo can have hundreds.
const MAX_ARTIFACTS: usize = 100_000;

/// Cancellation flags of running measurements, by the caller's id.
#[derive(Default)]
pub struct MeasureRegistry {
    running: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

impl MeasureRegistry {
    pub(super) fn start(&self, id: &str) -> AppResult<Arc<AtomicBool>> {
        let mut running = self.lock()?;
        if running.contains_key(id) {
            return Err(AppError::invalid_input(
                "This measurement is already running.",
            ));
        }
        let flag = Arc::new(AtomicBool::new(false));
        running.insert(id.to_string(), Arc::clone(&flag));
        Ok(flag)
    }

    pub(super) fn finish(&self, id: &str) {
        if let Ok(mut running) = self.running.lock() {
            running.remove(id);
        }
    }

    fn cancel(&self, id: &str) -> AppResult<bool> {
        Ok(match self.lock()?.get(id) {
            Some(flag) => {
                flag.store(true, Ordering::Relaxed);
                true
            }
            None => false,
        })
    }

    fn lock(&self) -> AppResult<std::sync::MutexGuard<'_, HashMap<String, Arc<AtomicBool>>>> {
        self.running
            .lock()
            .map_err(|_| AppError::new(ErrorCode::Io, "Measuring isn't available."))
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MeasureRequest {
    pub path: String,
    /// Relative to the project, such as `node_modules`.
    pub artifacts: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSize {
    /// As the webview sent it.
    pub path: String,
    pub measurement: Option<Measurement>,
    /// Why this project couldn't be measured. The others still are.
    pub error: Option<AppError>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MeasureProgress {
    pub measure_id: String,
    /// 0-based, out of `project_count`.
    pub project_index: usize,
    pub project_count: usize,
    pub entries: u64,
}

/// Measures each project in order, each with up to `limit` entries. A project that reaches
/// the limit comes back truncated and the others are still measured. Stops at the first one
/// that was cancelled, and leaves the rest without a result.
pub fn run(
    requests: &[MeasureRequest],
    roots: &[std::path::PathBuf],
    cancel: &AtomicBool,
    limit: u64,
    progress: &mut dyn FnMut(usize, u64),
) -> Vec<ProjectSize> {
    let index = std::cell::Cell::new(0);
    let mut report = |entries| progress(index.get(), entries);
    let mut budget = Budget::new(cancel, &mut report);
    let mut results = Vec::new();
    for (i, request) in requests.iter().enumerate() {
        index.set(i);
        if budget.cancel.load(Ordering::Relaxed) {
            break;
        }
        budget.entries_left = limit;
        let measured = project_dir(&request.path, roots)
            .and_then(|dir| health::measure(&dir, &request.artifacts, &mut budget));
        let stop = measured.as_ref().is_ok_and(|m| m.cancelled);
        results.push(match measured {
            Ok(measurement) => ProjectSize {
                path: request.path.clone(),
                measurement: Some(measurement),
                error: None,
            },
            Err(error) => ProjectSize {
                path: request.path.clone(),
                measurement: None,
                error: Some(error),
            },
        });
        if stop {
            break;
        }
    }
    results
}

pub(super) fn check(id: &str, projects: &[MeasureRequest]) -> AppResult<()> {
    if id.is_empty() || id.len() > MAX_ID_LEN {
        return Err(AppError::invalid_input("Invalid measurement id."));
    }
    if projects.len() > MAX_PROJECTS {
        return Err(AppError::invalid_input("Too many projects at once."));
    }
    if projects.iter().map(|p| p.artifacts.len()).sum::<usize>() > MAX_ARTIFACTS {
        return Err(AppError::invalid_input("Too many build folders at once."));
    }
    Ok(())
}

#[tauri::command]
pub async fn health_measure(
    app: AppHandle,
    store: State<'_, RootsStore>,
    registry: State<'_, MeasureRegistry>,
    measure_id: String,
    projects: Vec<MeasureRequest>,
) -> AppResult<Vec<ProjectSize>> {
    check(&measure_id, &projects)?;
    let roots = store.allowed_paths()?;
    let cancel = registry.start(&measure_id)?;
    let worker_app = app.clone();
    let worker_id = measure_id.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let project_count = projects.len();
        run(
            &projects,
            &roots,
            &cancel,
            health::MAX_ENTRIES,
            &mut |project_index, entries| {
                let event = MeasureProgress {
                    measure_id: worker_id.clone(),
                    project_index,
                    project_count,
                    entries,
                };
                if let Err(error) = worker_app.emit(PROGRESS_EVENT, event) {
                    eprintln!("failed to emit health progress: {error}");
                }
            },
        )
    })
    .await;
    app.state::<MeasureRegistry>().finish(&measure_id);
    result.map_err(|error| {
        AppError::new(ErrorCode::Io, "Measuring stopped unexpectedly.")
            .with_detail(error.to_string())
    })
}

/// Asks a running measurement to stop. Returns false if it already finished.
#[tauri::command]
pub fn health_cancel(registry: State<'_, MeasureRegistry>, measure_id: String) -> AppResult<bool> {
    registry.cancel(&measure_id)
}

#[cfg(test)]
#[path = "health_tests.rs"]
mod tests;
