//! DevLab's own data folder (Settings → About).

use super::blocking;
use crate::error::{AppError, AppResult, ErrorCode};
use crate::launch::{self, custom::CustomApps};
use crate::security::roots::RootsStore;
use crate::security::trusted::TrustedRepos;
use std::path::PathBuf;
use tauri::{AppHandle, Manager, State};

fn data_dir(app: &AppHandle) -> AppResult<PathBuf> {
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
/// trusted repository. It only takes permissions away. The webview clears the database.
#[tauri::command]
pub fn data_reset(
    roots: State<'_, RootsStore>,
    apps: State<'_, CustomApps>,
    trusted: State<'_, TrustedRepos>,
) -> AppResult<()> {
    trusted.clear()?;
    roots.clear()?;
    apps.clear()
}
