//! DevLab's system layer. Rust does system access and enforces safety; everything else
//! lives in TypeScript (docs/ARCHITECTURE.md, ADR-0002).

mod activity;
mod apply;
mod archive;
mod cleanup;
mod commands;
mod context;
mod deps;
mod desktop;
mod error;
mod file_edits;
mod files;
mod git;
mod health;
mod launch;
mod library;
mod menu;
mod running;
mod runs;
mod scaffold;
mod scanner;
mod security;
mod trash;
mod unsaved;
mod watch;

use desktop::Desktop;
use launch::custom::CustomApps;
use library::LibraryStore;
use security::roots::RootsStore;
use security::trusted::TrustedRepos;
use tauri::{Emitter, Manager};
use tauri_plugin_window_state::StateFlags;

/// Builds and runs the app.
pub fn run() {
    let builder = tauri::Builder::default();
    // Must be the first plugin. The window can be hidden, so people start DevLab again. Two
    // copies would overwrite each other's data.
    #[cfg(windows)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| {
        desktop::show_window(app);
    }));

    let result = builder
        .plugin(
            tauri_plugin_window_state::Builder::default()
                // DevLab always starts with a visible window, also after quitting hidden.
                .with_state_flags(StateFlags::all() & !StateFlags::VISIBLE)
                .build(),
        )
        // Used from Rust only, like the tray and the watcher.
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        // Used from Rust only (folder and file pickers); the webview is not granted dialog permissions.
        .plugin(tauri_plugin_dialog::init())
        // devlab.db is preloaded (tauri.conf.json → plugins.sql.preload); the webview may
        // select/execute on it but not load other databases.
        .plugin(tauri_plugin_sql::Builder::default().build())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            app.manage(RootsStore::load(data_dir.join("roots.json")));
            app.manage(archive::ArchiveStore::load(data_dir.join("archive.json")));
            app.manage(CustomApps::load(data_dir.join("apps.json")));
            app.manage(TrustedRepos::load(data_dir.join("trusted-repos.json")));
            app.manage(LibraryStore::load(data_dir.join("library.json")));
            app.manage(Desktop::load(data_dir.join("desktop.json")));
            app.manage(watch::Watching::default());
            app.manage(commands::scaffold::Creating::default());
            app.manage(git::write::WriteLocks::default());
            app.manage(unsaved::Unsaved::default());
            app.manage(commands::scan::ScanRegistry::default());
            app.manage(commands::health::MeasureRegistry::default());
            app.manage(commands::git::GitLimiter::default());
            desktop::apply(app.handle());
            Ok(())
        })
        .menu(menu::build)
        .on_window_event(unsaved::on_window_event)
        .on_menu_event(|app, event| {
            if event.id().as_ref() == menu::QUIT_ID {
                unsaved::quit(app);
                return;
            }
            if desktop::on_menu_event(app, event.id().as_ref()) {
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
            commands::health::health_measure,
            commands::health::health_cancel,
            commands::cleanup::health_clean_check,
            commands::cleanup::health_clean,
            commands::archive::archive_folder_get,
            commands::archive::archive_folder_choose,
            commands::archive::archive_check,
            commands::archive::archive_run,
            commands::deps::deps_check,
            commands::runs::run_plan,
            commands::runs::run_start,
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
            commands::git_changes::git_init,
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
            commands::context::context_find,
            commands::library::library_state,
            commands::library::library_create,
            commands::library::library_choose,
            commands::library::library_forget,
            commands::library::library_reveal,
            commands::library::library_items,
            commands::library::library_open,
            commands::library::library_save,
            commands::library::library_add,
            commands::library::library_trash,
            commands::library::library_history,
            commands::library::library_diff,
            commands::scaffold::scaffold_catalog,
            commands::scaffold::scaffold_plan,
            commands::scaffold::scaffold_create,
            commands::scaffold::scaffold_cancel,
            commands::scaffold::scaffold_reveal_leftover,
            commands::scaffold::scaffold_trash_leftover,
            commands::tools::tools_list,
            commands::kits::kits_list,
            commands::kits::kits_save,
            commands::kits::kits_trash,
            commands::kits::kits_sources,
            commands::kits::kits_apply,
            commands::kits::kits_save_manifest,
            commands::library::library_remote,
            commands::library::library_set_remote,
            commands::data::data_folder,
            commands::data::data_folder_reveal,
            commands::data::data_reset,
            commands::desktop::desktop_state,
            commands::desktop::desktop_set_shortcut,
            commands::desktop::desktop_set_tray,
            commands::desktop::desktop_set_projects,
            commands::desktop::watch_start,
            commands::desktop::watch_stop,
        ])
        .build(tauri::generate_context!());

    match result {
        Ok(app) => app.run(|_app, _event| {
            // A click on the icon in the Dock. The window can be hidden.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _event {
                desktop::show_window(_app);
            }
        }),
        Err(error) => {
            eprintln!("DevLab failed to start: {error}");
            std::process::exit(1);
        }
    }
}
