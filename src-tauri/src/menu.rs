//! The native app menu (SPEC-phase-1.md §1).
//!
//! Custom items emit a [`MENU_EVENT`] with an action name; the webview handles it in
//! `src/app/shell/useMenuActions.ts`.

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Runtime};

/// Event the webview listens to (`src/lib/ipc/menu.ts`).
pub const MENU_EVENT: &str = "menu://action";

const SETTINGS_ID: &str = "settings";
const RESCAN_ID: &str = "rescan";
const PALETTE_ID: &str = "palette";
/// Handled in Rust (`unsaved::quit`), so it isn't sent to the webview.
pub const QUIT_ID: &str = "quit";

/// Maps a menu item id to the action sent to the webview.
pub fn action_for(id: &str) -> Option<&'static str> {
    match id {
        SETTINGS_ID => Some("settings"),
        RESCAN_ID => Some("rescan"),
        PALETTE_ID => Some("palette"),
        _ => None,
    }
}

pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let settings = MenuItem::with_id(app, SETTINGS_ID, "Settings…", true, Some("CmdOrCtrl+,"))?;
    let rescan = MenuItem::with_id(app, RESCAN_ID, "Rescan all", true, Some("CmdOrCtrl+R"))?;
    let palette = MenuItem::with_id(
        app,
        PALETTE_ID,
        "Command palette…",
        true,
        Some("CmdOrCtrl+K"),
    )?;
    let quit = MenuItem::with_id(app, QUIT_ID, "Quit DevLab", true, Some("CmdOrCtrl+Q"))?;

    #[cfg(target_os = "macos")]
    {
        let app_menu = Submenu::with_items(
            app,
            "DevLab",
            true,
            &[
                &PredefinedMenuItem::about(app, Some("About DevLab"), None)?,
                &PredefinedMenuItem::separator(app)?,
                &settings,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::services(app, None)?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::hide(app, None)?,
                &PredefinedMenuItem::hide_others(app, None)?,
                &PredefinedMenuItem::show_all(app, None)?,
                &PredefinedMenuItem::separator(app)?,
                &quit,
            ],
        )?;
        // Without an Edit menu, Cmd+C / Cmd+V do not work in the macOS webview.
        let edit_menu = Submenu::with_items(
            app,
            "Edit",
            true,
            &[
                &PredefinedMenuItem::undo(app, None)?,
                &PredefinedMenuItem::redo(app, None)?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::cut(app, None)?,
                &PredefinedMenuItem::copy(app, None)?,
                &PredefinedMenuItem::paste(app, None)?,
                &PredefinedMenuItem::select_all(app, None)?,
            ],
        )?;
        let projects_menu = Submenu::with_items(app, "Projects", true, &[&palette, &rescan])?;
        let window_menu = Submenu::with_items(
            app,
            "Window",
            true,
            &[
                &PredefinedMenuItem::minimize(app, None)?,
                &PredefinedMenuItem::maximize(app, None)?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::close_window(app, None)?,
            ],
        )?;
        Menu::with_items(app, &[&app_menu, &projects_menu, &edit_menu, &window_menu])
    }

    #[cfg(not(target_os = "macos"))]
    {
        let file_menu = Submenu::with_items(
            app,
            "File",
            true,
            &[
                &palette,
                &rescan,
                &settings,
                &PredefinedMenuItem::separator(app)?,
                &quit,
            ],
        )?;
        Menu::with_items(app, &[&file_menu])
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn items_map_to_their_actions() {
        assert_eq!(action_for(SETTINGS_ID), Some("settings"));
        assert_eq!(action_for(RESCAN_ID), Some("rescan"));
        assert_eq!(action_for(PALETTE_ID), Some("palette"));
    }

    #[test]
    fn unknown_and_predefined_items_send_nothing() {
        assert_eq!(action_for("quit"), None);
        assert_eq!(action_for(""), None);
        assert_eq!(action_for("Settings"), None);
    }
}
