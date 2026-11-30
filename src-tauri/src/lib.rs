//! DevLab's system layer. Rust does system access and enforces safety; everything else
//! lives in TypeScript (docs/ARCHITECTURE.md, ADR-0002).

mod activity;
mod commands;
mod error;
mod git;
mod menu;
mod scanner;
mod security;

use security::roots::RootsStore;
use tauri::{Emitter, Manager};

/// Builds and runs the app.
pub fn run() {
    let result = tauri::Builder::default()
        .plugin(tauri_plugin_window_state::Builder::default().build())
        // Used from Rust only (roots_add); the webview is not granted dialog permissions.
        .plugin(tauri_plugin_dialog::init())
        // devlab.db is preloaded (tauri.conf.json → plugins.sql.preload); the webview may
        // select/execute on it but not load other databases.
        .plugin(tauri_plugin_sql::Builder::default().build())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            app.manage(RootsStore::load(data_dir.join("roots.json")));
            app.manage(commands::scan::ScanRegistry::default());
            app.manage(commands::git::GitLimiter::default());
            Ok(())
        })
        .menu(menu::build)
        .on_menu_event(|app, event| {
            if let Some(action) = menu::action_for(event.id().as_ref()) {
                if let Err(error) = app.emit(menu::MENU_EVENT, action) {
                    eprintln!("failed to emit menu action {action}: {error}");
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::roots::roots_add,
            commands::roots::roots_list,
            commands::roots::roots_remove,
            commands::scan::scan_roots,
            commands::scan::scan_cancel,
            commands::fs::fs_read_text,
            commands::fs::fs_stat,
            commands::git::git_version,
            commands::git::git_summary,
            commands::project::project_inspect,
            commands::project::activity_newest_mtime,
        ])
        .run(tauri::generate_context!());

    if let Err(error) = result {
        eprintln!("DevLab failed to start: {error}");
        std::process::exit(1);
    }
}
