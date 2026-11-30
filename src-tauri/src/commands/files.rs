//! The Files tab: `files_list`, `files_open` and `files_reveal` (SPEC-phase-2.md §2). Each
//! takes a project folder and a path inside it. See `crate::files` for the rules.

use super::{blocking, project_dir};
use crate::error::AppResult;
use crate::files::{self, Listing, OpenedFile};
use crate::launch;
use crate::security::roots::RootsStore;
use tauri::State;

#[tauri::command]
pub async fn files_list(
    roots: State<'_, RootsStore>,
    project: String,
    folder: String,
) -> AppResult<Listing> {
    let dir = project_dir(&project, &roots.allowed_paths()?)?;
    let (root, inside) = (dir.clone(), folder.clone());
    let mut listing = blocking(move || files::read_folder(&root, &inside)).await?;
    files::mark_ignored(&dir, &folder, &mut listing).await;
    Ok(listing)
}

#[tauri::command]
pub async fn files_open(
    roots: State<'_, RootsStore>,
    project: String,
    file: String,
) -> AppResult<OpenedFile> {
    let dir = project_dir(&project, &roots.allowed_paths()?)?;
    blocking(move || files::open(&dir, &file)).await
}

/// Shows a file or folder in Explorer or Finder, without opening it.
#[tauri::command]
pub async fn files_reveal(
    roots: State<'_, RootsStore>,
    project: String,
    file: String,
) -> AppResult<()> {
    let dir = project_dir(&project, &roots.allowed_paths()?)?;
    blocking(move || launch::reveal(&files::existing(&dir, &file)?)).await
}
