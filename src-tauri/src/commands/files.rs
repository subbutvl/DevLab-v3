//! The Files tab (SPEC-phase-2.md §2 and §3). Each command takes a project folder and a
//! path inside it. See `crate::files` and `crate::file_edits` for the rules.

use super::{blocking, project_dir};
use crate::error::AppResult;
use crate::file_edits::{self, Contents, NewKind, Saved};
use crate::files::{self, Listing, OpenedFile};
use crate::launch;
use crate::security::roots::RootsStore;
use crate::unsaved::Unsaved;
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

/// `expected` is the version that was opened. Null overwrites, after a confirmation.
#[tauri::command]
pub async fn files_save(
    roots: State<'_, RootsStore>,
    project: String,
    file: String,
    text: String,
    expected: Option<String>,
) -> AppResult<Saved> {
    let dir = project_dir(&project, &roots.allowed_paths()?)?;
    blocking(move || file_edits::save(&dir, &file, &text, expected.as_deref())).await
}

/// Creates an empty file or a folder, and returns its path in the project.
#[tauri::command]
pub async fn files_create(
    roots: State<'_, RootsStore>,
    project: String,
    folder: String,
    name: String,
    kind: NewKind,
) -> AppResult<String> {
    let dir = project_dir(&project, &roots.allowed_paths()?)?;
    blocking(move || file_edits::create(&dir, &folder, &name, kind)).await
}

/// Renames in the same folder, and returns the new path in the project.
#[tauri::command]
pub async fn files_rename(
    roots: State<'_, RootsStore>,
    project: String,
    path: String,
    name: String,
) -> AppResult<String> {
    let allowed = roots.allowed_paths()?;
    let dir = project_dir(&project, &allowed)?;
    blocking(move || file_edits::rename(&dir, &path, &name, &allowed)).await
}

/// What would be deleted, for the confirmation.
#[tauri::command]
pub async fn files_contents(
    roots: State<'_, RootsStore>,
    project: String,
    path: String,
) -> AppResult<Contents> {
    let dir = project_dir(&project, &roots.allowed_paths()?)?;
    blocking(move || file_edits::contents(&dir, &path)).await
}

/// Moves a file or folder to the Recycle Bin or Trash.
#[tauri::command]
pub async fn files_trash(
    roots: State<'_, RootsStore>,
    project: String,
    path: String,
) -> AppResult<()> {
    let allowed = roots.allowed_paths()?;
    let dir = project_dir(&project, &allowed)?;
    blocking(move || file_edits::trash(&dir, &path, &allowed)).await
}

/// Says which file has unsaved changes, if any, so that closing the window asks first.
#[tauri::command]
pub fn files_set_unsaved(unsaved: State<'_, Unsaved>, file: Option<String>) {
    unsaved.set(file);
}
