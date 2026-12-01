//! Opening projects in other programs (SPEC-phase-1.md §9). See `crate::launch` for the
//! safety rules. No command accepts a program path: it comes from DevLab's own list or
//! from the native file picker.

use super::{blocking, project_dir, work_dir};
use crate::error::{AppError, AppResult};
use crate::launch::custom::{CustomApps, NewApp};
use crate::launch::{self, AppInfo, AppKind};
use crate::library::LibraryStore;
use crate::security::roots::RootsStore;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

/// The editors and terminals for this system, with whether each one is installed.
#[tauri::command]
pub async fn apps_list(apps: State<'_, CustomApps>) -> AppResult<Vec<AppInfo>> {
    let custom = apps.list()?;
    blocking(move || Ok(launch::list(&custom))).await
}

/// Adds a custom program. The user chooses it in the native file picker, then confirms the
/// exact command in a native dialog: the webview can do neither. Returns false if the user
/// cancels. Async, so the dialogs don't block the main thread.
#[tauri::command]
pub async fn apps_add_custom(
    app: AppHandle,
    apps: State<'_, CustomApps>,
    roots: State<'_, RootsStore>,
    kind: AppKind,
    label: String,
    args: Vec<String>,
) -> AppResult<bool> {
    let new = NewApp { kind, label, args }.validate()?;
    apps.ensure_space()?;

    let picker = app.dialog().file().set_title("Choose a program");
    #[cfg(windows)]
    let picker = picker.add_filter("Programs", &["exe"]);
    let Some(picked) = picker.blocking_pick_file() else {
        return Ok(false);
    };
    let program = picked.into_path().map_err(|e| {
        AppError::invalid_input("Couldn't use that program.").with_detail(e.to_string())
    })?;
    let custom = new.with_program(&program, &roots.allowed_paths()?)?;

    let allowed = app
        .dialog()
        .message(custom.confirmation())
        .title("Allow this program?")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Allow".to_string(),
            "Cancel".to_string(),
        ))
        .blocking_show();
    if allowed {
        apps.add(custom)?;
    }
    Ok(allowed)
}

#[tauri::command]
pub fn apps_remove_custom(apps: State<'_, CustomApps>, id: String) -> AppResult<()> {
    apps.remove(&id)
}

async fn open(app: &AppHandle, kind: AppKind, path: &str, id: String) -> AppResult<()> {
    let mut allowed = app.state::<RootsStore>().allowed_paths()?;
    let dir = work_dir(app, path)?;
    // No program from the library either.
    allowed.extend(app.state::<LibraryStore>().saved());
    let custom = app.state::<CustomApps>().list()?;
    blocking(move || launch::start(&launch::plan(kind, &id, &dir, &custom, &allowed)?)).await
}

#[tauri::command]
pub async fn launch_editor(app: AppHandle, path: String, editor_id: String) -> AppResult<()> {
    open(&app, AppKind::Editor, &path, editor_id).await
}

#[tauri::command]
pub async fn launch_terminal(app: AppHandle, path: String, terminal_id: String) -> AppResult<()> {
    open(&app, AppKind::Terminal, &path, terminal_id).await
}

/// Shows a project's folder in Explorer or Finder.
#[tauri::command]
pub async fn reveal_path(roots: State<'_, RootsStore>, path: String) -> AppResult<()> {
    let dir = project_dir(&path, &roots.allowed_paths()?)?;
    blocking(move || launch::reveal(&dir)).await
}
