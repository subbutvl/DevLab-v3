//! DevLab's system layer. Rust does system access and enforces safety; everything else
//! lives in TypeScript (docs/ARCHITECTURE.md, ADR-0002).

mod menu;

use tauri::Emitter;

/// Builds and runs the app.
pub fn run() {
    let result = tauri::Builder::default()
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .menu(menu::build)
        .on_menu_event(|app, event| {
            if let Some(action) = menu::action_for(event.id().as_ref()) {
                if let Err(error) = app.emit(menu::MENU_EVENT, action) {
                    eprintln!("failed to emit menu action {action}: {error}");
                }
            }
        })
        .run(tauri::generate_context!());

    if let Err(error) = result {
        eprintln!("DevLab failed to start: {error}");
        std::process::exit(1);
    }
}
