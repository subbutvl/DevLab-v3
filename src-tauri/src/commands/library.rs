//! The AI context library (SPEC-phase-3.md §4). Rust knows its folder, so no command takes
//! one. Paths are below `items/`. See `crate::library` for the rules.

use super::data::data_dir;
use super::git_changes::{repo_dir, trusted_repo};
use super::{blocking, LIBRARY};
use crate::error::{AppError, AppResult, ErrorCode};
use crate::file_edits::Saved;
use crate::files::OpenedFile;
use crate::git::changes::Diff;
use crate::git::history::{self, LogPage};
use crate::git::remote::{self, RemoteState};
use crate::git::write::WriteLocks;
use crate::launch;
use crate::library::{self, Items, LibraryStore, NewItem};
use crate::security::roots::RootsStore;
use serde::Serialize;
use std::path::PathBuf;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

/// Where the library can't be: in or around the scan roots and DevLab's own data.
fn forbidden(app: &AppHandle) -> AppResult<Vec<PathBuf>> {
    let mut folders = app.state::<RootsStore>().allowed_paths()?;
    let data = data_dir(app)?;
    folders.push(dunce::canonicalize(&data).unwrap_or(data));
    Ok(folders)
}

pub(super) fn folder(app: &AppHandle) -> AppResult<PathBuf> {
    app.state::<LibraryStore>().folder(&forbidden(app)?)
}

#[derive(Debug, Serialize)]
pub struct LibraryState {
    path: PathBuf,
    /// Empty if there is a problem.
    name: String,
    description: String,
    /// Why it can't be used now, or None.
    problem: Option<AppError>,
}

/// None if no library was chosen yet.
#[tauri::command]
pub async fn library_state(app: AppHandle) -> AppResult<Option<LibraryState>> {
    blocking(move || {
        let Some(path) = app.state::<LibraryStore>().saved() else {
            return Ok(None);
        };
        let info = folder(&app).and_then(|folder| library::read_info(&folder));
        Ok(Some(match info {
            Ok(info) => LibraryState {
                path,
                name: info.name,
                description: info.description,
                problem: None,
            },
            Err(error) => LibraryState {
                path,
                name: String::new(),
                description: String::new(),
                problem: Some(error),
            },
        }))
    })
    .await
}

/// Opens the native folder picker. None if it's cancelled.
fn pick(app: &AppHandle, title: &str) -> AppResult<Option<PathBuf>> {
    app.dialog()
        .file()
        .set_title(title)
        .blocking_pick_folder()
        .map(|picked| {
            picked.into_path().map_err(|error| {
                AppError::invalid_input("Couldn't use that folder.").with_detail(error.to_string())
            })
        })
        .transpose()
}

/// Creates a library in an empty folder from the native picker. False if it's cancelled.
#[tauri::command]
pub async fn library_create(app: AppHandle, store: State<'_, LibraryStore>) -> AppResult<bool> {
    let Some(picked) = pick(&app, "Choose an empty folder for the library")? else {
        return Ok(false);
    };
    let folder = library::check_new(&picked, &forbidden(&app)?)?;
    crate::git::init(&folder).await?;
    library::write_new(&folder)?;
    store.set(Some(folder))?;
    Ok(true)
}

/// Uses an existing library from the native picker. False if it's cancelled. It isn't
/// changed, and nothing in it runs.
#[tauri::command]
pub async fn library_choose(app: AppHandle, store: State<'_, LibraryStore>) -> AppResult<bool> {
    let Some(picked) = pick(&app, "Choose a library folder")? else {
        return Ok(false);
    };
    let folder = library::check_existing(&picked, &forbidden(&app)?)?;
    store.set(Some(folder))?;
    Ok(true)
}

/// Forgets where the library is. Its folder doesn't change.
#[tauri::command]
pub fn library_forget(store: State<'_, LibraryStore>) -> AppResult<()> {
    store.set(None)
}

/// Shows the library's folder in Explorer or Finder.
#[tauri::command]
pub async fn library_reveal(app: AppHandle) -> AppResult<()> {
    blocking(move || launch::reveal(&folder(&app)?)).await
}

#[tauri::command]
pub async fn library_items(app: AppHandle) -> AppResult<Items> {
    blocking(move || library::read_items(&folder(&app)?)).await
}

#[tauri::command]
pub async fn library_open(app: AppHandle, path: String) -> AppResult<OpenedFile> {
    blocking(move || library::open(&folder(&app)?, &path)).await
}

/// `expected` is the version that was opened.
#[tauri::command]
pub async fn library_save(
    app: AppHandle,
    path: String,
    text: String,
    expected: String,
) -> AppResult<Saved> {
    blocking(move || library::save(&folder(&app)?, &path, &text, &expected)).await
}

#[tauri::command]
pub async fn library_add(app: AppHandle, item: NewItem) -> AppResult<()> {
    blocking(move || library::add(&folder(&app)?, &item)).await
}

/// Moves an item to the Recycle Bin or Trash. Ask first.
#[tauri::command]
pub async fn library_trash(app: AppHandle, r#type: String, slug: String) -> AppResult<()> {
    blocking(move || library::trash(&folder(&app)?, &r#type, &slug)).await
}

/// The commits that changed a file, the newest first. At most 100.
#[tauri::command]
pub async fn library_history(app: AppHandle, path: String) -> AppResult<LogPage> {
    library::check_history_path(&path)?;
    history::of_file(&checked(app).await?, &path).await
}

/// What a commit changed in one file.
#[tauri::command]
pub async fn library_diff(app: AppHandle, hash: String, path: String) -> AppResult<Diff> {
    library::check_history_path(&path)?;
    history::diff(&checked(app).await?, &hash, &path, None).await
}

/// The library's remote, and whether it can be set. Needs no trust.
#[tauri::command]
pub async fn library_remote(app: AppHandle) -> AppResult<RemoteState> {
    remote::state(&repo_dir(&app, LIBRARY)?).await
}

/// Sets the remote after a native confirmation that shows the address. Otherwise, the
/// webview could send the library anywhere. Returns false if it's cancelled. Nothing is
/// sent.
#[tauri::command]
pub async fn library_set_remote(
    app: AppHandle,
    locks: State<'_, WriteLocks>,
    url: String,
) -> AppResult<bool> {
    remote::check_url(&url)?;
    let repo = trusted_repo(&app, LIBRARY)?;
    let _lock = locks.lock(&repo)?;
    let confirmed = app
        .dialog()
        .message(remote::confirmation(&url))
        .title("Use this remote for your library?")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Use this remote".to_string(),
            "Cancel".to_string(),
        ))
        .blocking_show();
    if confirmed {
        remote::set(&repo, &url).await?;
    }
    Ok(confirmed)
}

async fn checked(app: AppHandle) -> AppResult<PathBuf> {
    blocking(move || folder(&app))
        .await
        .map_err(|error| match error.code {
            ErrorCode::NotFound => AppError::not_found("The library isn't available."),
            _ => error,
        })
}
