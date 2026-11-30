//! Scan-root allowlist commands. A root can only be added through the native folder
//! picker opened here in Rust (ADR-0007 §1); no command accepts a root path.

use crate::error::{AppError, AppResult};
use crate::library::LibraryStore;
use crate::security::paths;
use crate::security::roots::{Root, RootsStore};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

/// Opens the folder picker and adds the chosen folder. Returns `None` if the user cancels.
/// Async so the blocking picker runs off the main thread.
#[tauri::command]
pub async fn roots_add(
    app: AppHandle,
    roots: State<'_, RootsStore>,
    library: State<'_, LibraryStore>,
) -> AppResult<Option<Root>> {
    let picked = app
        .dialog()
        .file()
        .set_title("Add a folder to scan")
        .blocking_pick_folder();
    let Some(picked) = picked else {
        return Ok(None);
    };
    let folder = picked.into_path().map_err(|e| {
        AppError::invalid_input("Couldn't use that folder.").with_detail(e.to_string())
    })?;
    library.check_root(&paths::resolve(&folder)?)?;
    roots.add(&folder).map(Some)
}

#[tauri::command]
pub fn roots_list(roots: State<'_, RootsStore>) -> AppResult<Vec<Root>> {
    roots.list()
}

#[tauri::command]
pub fn roots_remove(roots: State<'_, RootsStore>, id: String) -> AppResult<()> {
    roots.remove(&id)
}
