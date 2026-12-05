//! Build and test records (ADR-0015, SPEC-phase-7.md §10). `run_plan` says what would run
//! and runs nothing. `run_start` needs a trusted repository, checks the plan again, and
//! streams the output (`run://output`). `health_cancel` stops it with everything it started.

use super::git::has_git;
use super::health::MeasureRegistry;
use super::project_dir;
use crate::deps::stack_dir;
use crate::error::{AppError, AppResult, ErrorCode};
use crate::library::LibraryStore;
use crate::runs::{self, Finished, Kind, Plan, RunGuard, Tool};
use crate::security::roots::RootsStore;
use crate::security::trusted::TrustedRepos;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tauri::{AppHandle, Emitter, Manager, State};

pub const OUTPUT_EVENT: &str = "run://output";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunRequest {
    /// The project's absolute path.
    pub path: String,
    /// The stack's folder, relative to the project.
    pub root: String,
    pub tool: String,
    pub kind: Kind,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct OutputLine {
    run_id: String,
    line: String,
}

fn prepare(roots: &RootsStore, request: &RunRequest) -> AppResult<(Tool, PathBuf, Plan)> {
    let tool = Tool::parse(&request.tool)?;
    let project = project_dir(&request.path, &roots.allowed_paths()?)?;
    let dir = stack_dir(&project, &request.root)?;
    let plan = runs::plan(tool, request.kind, &dir)?;
    Ok((tool, dir, plan))
}

/// Everything `run_start` checks before anything runs: an allowed project that is a trusted
/// git repository itself, a stack folder inside it, and the same plan that was confirmed.
fn checked(
    trusted: &TrustedRepos,
    allowed: &[PathBuf],
    request: &RunRequest,
    confirmed: &Plan,
) -> AppResult<(Tool, PathBuf, Plan)> {
    let tool = Tool::parse(&request.tool)?;
    let project = project_dir(&request.path, allowed)?;
    if !has_git(&project) {
        return Err(AppError::not_found("This project isn't a git repository."));
    }
    trusted.check(&project)?;
    let dir = stack_dir(&project, &request.root)?;
    let plan = runs::plan(tool, request.kind, &dir)?;
    if &plan != confirmed {
        return Err(AppError::new(
            ErrorCode::Conflict,
            "What would run changed since you confirmed it. Look at it again.",
        ));
    }
    Ok((tool, dir, plan))
}

/// What would run, for the confirmation. Needs no trust: nothing runs.
#[tauri::command]
pub fn run_plan(roots: State<'_, RootsStore>, request: RunRequest) -> AppResult<Plan> {
    prepare(&roots, &request).map(|(_, _, plan)| plan)
}

/// Runs the confirmed command. `confirmed` is the plan the user saw; if the script or the
/// command changed since, nothing runs.
#[tauri::command]
pub async fn run_start(
    app: AppHandle,
    registry: State<'_, MeasureRegistry>,
    roots: State<'_, RootsStore>,
    library: State<'_, LibraryStore>,
    run_id: String,
    request: RunRequest,
    confirmed: Plan,
) -> AppResult<Finished> {
    let (tool, dir, plan) = checked(
        &app.state::<TrustedRepos>(),
        &roots.allowed_paths()?,
        &request,
        &confirmed,
    )?;
    let guard = RunGuard::take()?;
    let mut forbidden = roots.allowed_paths()?;
    forbidden.extend(library.saved());
    let cancel = registry.start(&run_id)?;
    let on_line = |line: String| {
        let event = OutputLine {
            run_id: run_id.clone(),
            line,
        };
        if let Err(error) = app.emit(OUTPUT_EVENT, event) {
            eprintln!("failed to emit the output: {error}");
        }
    };
    let result = runs::start(
        tool,
        request.kind,
        &plan,
        &dir,
        &forbidden,
        &cancel,
        &on_line,
    )
    .await;
    registry.finish(&run_id);
    drop(guard);
    result
}

#[cfg(test)]
mod tests;
