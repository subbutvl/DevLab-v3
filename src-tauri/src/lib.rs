//! DevLab's system layer. Rust does system access and enforces safety; everything else
//! lives in TypeScript (docs/ARCHITECTURE.md, ADR-0002).

mod activity;
mod commands;
mod error;
mod file_edits;
mod files;
mod git;
mod launch;
mod menu;
mod scanner;
mod security;
mod trash;
mod unsaved;

use launch::custom::CustomApps;
use security::roots::RootsStore;
use security::trusted::TrustedRepos;
use tauri::{Emitter, Manager};

/// Builds and runs the app.
pub fn run() {
    let result = tauri::Builder::default()
        .plugin(tauri_plugin_window_state::Builder::default().build())
        // Used from Rust only (folder and file pickers); the webview is not granted dialog permissions.
        .plugin(tauri_plugin_dialog::init())
        // devlab.db is preloaded (tauri.conf.json → plugins.sql.preload); the webview may
        // select/execute on it but not load other databases.
        .plugin(tauri_plugin_sql::Builder::default().build())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            app.manage(RootsStore::load(data_dir.join("roots.json")));
            app.manage(CustomApps::load(data_dir.join("apps.json")));
            app.manage(TrustedRepos::load(data_dir.join("trusted-repos.json")));
            app.manage(git::write::WriteLocks::default());
            app.manage(unsaved::Unsaved::default());
            app.manage(commands::scan::ScanRegistry::default());
            app.manage(commands::git::GitLimiter::default());
            Ok(())
        })
        .menu(menu::build)
        .on_window_event(unsaved::on_window_event)
        .on_menu_event(|app, event| {
            if event.id().as_ref() == menu::QUIT_ID {
                unsaved::quit(app);
                return;
            }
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
            commands::files::files_list,
            commands::files::files_open,
            commands::files::files_reveal,
            commands::files::files_save,
            commands::files::files_create,
            commands::files::files_rename,
            commands::files::files_contents,
            commands::files::files_trash,
            commands::files::files_set_unsaved,
            commands::git::git_version,
            commands::git::git_summary,
            commands::git_changes::git_changes,
            commands::git_changes::git_diff,
            commands::git_changes::git_history_start,
            commands::git_changes::git_log,
            commands::git_changes::git_commit_info,
            commands::git_changes::git_commit_diff,
            commands::git_changes::git_stage,
            commands::git_changes::git_unstage,
            commands::git_changes::git_commit,
            commands::git_changes::git_trust,
            commands::git_changes::git_trusted_list,
            commands::git_changes::git_untrust,
            commands::git_sync::git_refs,
            commands::git_sync::git_fetch,
            commands::git_sync::git_pull,
            commands::git_sync::git_push,
            commands::git_sync::git_cancel,
            commands::git_sync::git_switch,
            commands::git_sync::git_branch_create,
            commands::links::link_open,
            commands::project::project_locate,
            commands::project::project_inspect,
            commands::project::activity_newest_mtime,
            commands::launch::apps_list,
            commands::launch::apps_add_custom,
            commands::launch::apps_remove_custom,
            commands::launch::launch_editor,
            commands::launch::launch_terminal,
            commands::launch::reveal_path,
            commands::data::data_folder,
            commands::data::data_folder_reveal,
            commands::data::data_reset,
        ])
        .run(tauri::generate_context!());

    if let Err(error) = result {
        eprintln!("DevLab failed to start: {error}");
        std::process::exit(1);
    }
}
