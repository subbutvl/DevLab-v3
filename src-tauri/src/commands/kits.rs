//! Kits (SPEC-phase-3.md §6). The library's folder comes from Rust. Projects are checked
//! with [`project_dir`], so nothing here can write to the library as if it were a project.

use super::library::folder;
use super::{blocking, project_dir};
use crate::apply::{self, Applied, FileWrite};
use crate::error::AppResult;
use crate::file_edits::Saved;
use crate::library::kits::{self, Kits};
use crate::security::roots::RootsStore;
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn kits_list(app: AppHandle) -> AppResult<Kits> {
    blocking(move || kits::read(&folder(&app)?)).await
}

/// `expected` is the version that was read. None creates a new kit.
#[tauri::command]
pub async fn kits_save(
    app: AppHandle,
    slug: String,
    json: String,
    expected: Option<String>,
) -> AppResult<Saved> {
    blocking(move || kits::save(&folder(&app)?, &slug, &json, expected.as_deref())).await
}

/// Moves a kit to the Recycle Bin or Trash. Ask first.
#[tauri::command]
pub async fn kits_trash(app: AppHandle, slug: String) -> AppResult<()> {
    blocking(move || kits::trash(&folder(&app)?, &slug)).await
}

/// The last commit of each library file, or null if it isn't exactly as committed.
#[tauri::command]
pub async fn kits_sources(app: AppHandle, paths: Vec<String>) -> AppResult<Vec<Option<String>>> {
    let library = blocking(move || folder(&app)).await?;
    kits::sources(&library, &paths).await
}

/// Writes files into a project. Only after the user saw and confirmed all of them.
#[tauri::command]
pub async fn kits_apply(
    roots: State<'_, RootsStore>,
    project: String,
    files: Vec<FileWrite>,
) -> AppResult<Applied> {
    let dir = project_dir(&project, &roots.allowed_paths()?)?;
    blocking(move || apply::apply(&dir, &files)).await
}

/// Saves the project's `.devlab/kit.json`. With None, it must not exist yet.
#[tauri::command]
pub async fn kits_save_manifest(
    roots: State<'_, RootsStore>,
    project: String,
    text: String,
    expected: Option<String>,
) -> AppResult<Saved> {
    let dir = project_dir(&project, &roots.allowed_paths()?)?;
    blocking(move || apply::save_manifest(&dir, &text, expected.as_deref())).await
}
