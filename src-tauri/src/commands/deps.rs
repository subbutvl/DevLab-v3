//! Dependency checks (ADR-0014, SPEC-phase-7.md §9). The webview sends the project, the
//! stack's folder and the tool's id; Rust picks the commands. Only after the user confirmed
//! in the webview. `health_cancel` stops a check.

use super::health::MeasureRegistry;
use super::project_dir;
use crate::deps::{self, Checked, Tool};
use crate::error::AppResult;
use crate::library::LibraryStore;
use crate::security::roots::RootsStore;
use tauri::State;

/// Runs the tool's two commands in the stack's folder and returns what they wrote.
#[tauri::command]
pub async fn deps_check(
    registry: State<'_, MeasureRegistry>,
    roots: State<'_, RootsStore>,
    library: State<'_, LibraryStore>,
    check_id: String,
    path: String,
    root: String,
    tool: String,
) -> AppResult<Checked> {
    let tool = Tool::parse(&tool)?;
    let allowed = roots.allowed_paths()?;
    let project = project_dir(&path, &allowed)?;
    let dir = deps::stack_dir(&project, &root)?;
    // A program inside a project, or in the library, could have been replaced by one.
    let mut forbidden = allowed;
    forbidden.extend(library.saved());
    let cancel = registry.start(&check_id)?;
    let result = deps::check(tool, &dir, &forbidden, &cancel).await;
    registry.finish(&check_id);
    result
}
