//! DevLab's own data folder (Settings → About).

use super::blocking;
use crate::archive::ArchiveStore;
use crate::error::{AppError, AppResult, ErrorCode};
use crate::launch::{self, custom::CustomApps};
use crate::library::LibraryStore;
use crate::security::roots::RootsStore;
use crate::security::trusted::TrustedRepos;
use crate::watch::Watching;
use std::path::PathBuf;
use tauri::{AppHandle, Manager, State};

pub(super) fn data_dir(app: &AppHandle) -> AppResult<PathBuf> {
    app.path().app_data_dir().map_err(|error| {
        AppError::new(ErrorCode::Io, "Couldn't find the data folder.")
            .with_detail(error.to_string())
    })
}

#[tauri::command]
pub fn data_folder(app: AppHandle) -> AppResult<PathBuf> {
    data_dir(&app)
}

/// Shows the data folder in Explorer or Finder. Takes no path, so it can't show another one.
#[tauri::command]
pub async fn data_folder_reveal(app: AppHandle) -> AppResult<()> {
    let dir = data_dir(&app)?;
    blocking(move || {
        let dir = dunce::canonicalize(&dir)
            .map_err(|error| AppError::io("Couldn't open the data folder.", &error))?;
        launch::reveal(&dir)
    })
    .await
}

/// The Rust half of "Reset all data": forgets every scan root, custom program and
/// trusted repository, forgets where the library and the archive folder are (its folder stays), and turns off the shortcut, the tray icon and watching. It only
/// takes permissions away. The webview clears the database.
#[tauri::command]
pub fn data_reset(
    app: AppHandle,
    watching: State<'_, Watching>,
    library: State<'_, LibraryStore>,
    roots: State<'_, RootsStore>,
    apps: State<'_, CustomApps>,
    trusted: State<'_, TrustedRepos>,
    archive: State<'_, ArchiveStore>,
) -> AppResult<()> {
    watching.stop_all();
    library.set(None)?;
    archive.set(None)?;
    crate::desktop::reset(&app)?;
    trusted.clear()?;
    roots.clear()?;
    apps.clear()
}
