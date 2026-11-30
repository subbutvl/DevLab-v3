//! Settings for the global shortcut and the tray, and watching the open project
//! (SPEC-phase-2.md §8). The first ones aren't async, so they run on the main thread, as
//! `crate::desktop` expects.

use super::{blocking, project_dir};
use crate::desktop::{self, Desktop, DesktopState, TrayProjects};
use crate::error::AppResult;
use crate::scanner::SkipDirs;
use crate::security::roots::RootsStore;
use crate::watch::Watching;
use tauri::{AppHandle, Emitter, Manager, State};

/// Sent with the project's path, as the webview sent it.
pub const CHANGED_EVENT: &str = "watch://changed";

#[tauri::command]
pub fn desktop_state(desktop: State<'_, Desktop>) -> DesktopState {
    desktop.state()
}

/// Null turns it off. CONFLICT if another program uses it: the old one then stays.
#[tauri::command]
pub fn desktop_set_shortcut(app: AppHandle, shortcut: Option<String>) -> AppResult<()> {
    desktop::set_shortcut(&app, shortcut)
}

/// `keep_running` needs the tray icon.
#[tauri::command]
pub fn desktop_set_tray(app: AppHandle, tray: bool, keep_running: bool) -> AppResult<()> {
    desktop::set_tray(&app, tray, keep_running)
}

/// The projects in the tray menu. The webview keeps the list of projects.
#[tauri::command]
pub fn desktop_set_projects(app: AppHandle, projects: TrayProjects) -> AppResult<()> {
    desktop::set_projects(&app, projects)
}

/// Watches this project instead of the last one. `skip_dirs` are folders that don't count.
#[tauri::command]
pub async fn watch_start(
    app: AppHandle,
    roots: State<'_, RootsStore>,
    project: String,
    skip_dirs: Vec<String>,
) -> AppResult<()> {
    let dir = project_dir(&project, &roots.allowed_paths()?)?;
    let skip = SkipDirs::new(&skip_dirs)?;
    blocking(move || {
        let reporter = app.clone();
        let name = project.clone();
        app.state::<Watching>().start(project, &dir, skip, move || {
            if let Err(error) = reporter.emit(CHANGED_EVENT, &name) {
                eprintln!("failed to report a change: {error}");
            }
        })
    })
    .await
}

/// Does nothing if another project is watched by now.
#[tauri::command]
pub async fn watch_stop(app: AppHandle, project: String) -> AppResult<()> {
    blocking(move || {
        app.state::<Watching>().stop(&project);
        Ok(())
    })
    .await
}
