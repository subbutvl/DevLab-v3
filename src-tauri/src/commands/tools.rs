//! The tools that create projects (SPEC-phase-4.md §2). Read-only: see
//! `crate::scaffold::tools`.

use crate::error::AppResult;
use crate::library::LibraryStore;
use crate::scaffold::tools::{self, Tool};
use crate::security::roots::RootsStore;
use tauri::State;

/// Takes nothing from the webview, so it can't choose what is looked for or run.
#[tauri::command]
pub async fn tools_list(
    roots: State<'_, RootsStore>,
    library: State<'_, LibraryStore>,
) -> AppResult<Vec<Tool>> {
    let mut forbidden = roots.allowed_paths()?;
    forbidden.extend(library.saved());
    Ok(tools::list(&forbidden).await)
}
