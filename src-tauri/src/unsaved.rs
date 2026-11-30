//! Asks before the window closes with unsaved changes (SPEC-phase-2.md §3). The question is
//! a native dialog, so the window can still be closed if the webview doesn't respond.

use std::sync::{Mutex, PoisonError};
use tauri::{AppHandle, Manager, Runtime, Window, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

const MAX_NAME_CHARS: usize = 100;

#[derive(Debug, Default)]
struct State {
    /// The file with unsaved changes, for the question.
    file: Option<String>,
    asking: bool,
}

#[derive(Debug, Default)]
pub struct Unsaved(Mutex<State>);

#[derive(Debug, PartialEq, Eq)]
enum OnClose {
    Close,
    Ask(String),
    /// The question is already open.
    Wait,
}

impl Unsaved {
    fn state(&self) -> std::sync::MutexGuard<'_, State> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn set(&self, file: Option<String>) {
        self.state().file = file.map(|name| readable(&name));
    }

    fn on_close(&self) -> OnClose {
        let mut state = self.state();
        match state.file.clone() {
            None => OnClose::Close,
            Some(_) if state.asking => OnClose::Wait,
            Some(file) => {
                state.asking = true;
                OnClose::Ask(file)
            }
        }
    }

    fn answered(&self) {
        self.state().asking = false;
    }
}

/// The name comes from the webview, so it must not be able to change how the question reads.
fn readable(name: &str) -> String {
    let safe: String = name
        .chars()
        .filter(|c| {
            !c.is_control()
                && !matches!(c, '\u{200b}'..='\u{200f}' | '\u{2028}'..='\u{202e}'
                    | '\u{2060}'..='\u{206f}' | '\u{feff}')
        })
        .take(MAX_NAME_CHARS)
        .collect();
    if safe.trim().is_empty() {
        "A file".to_string()
    } else {
        safe
    }
}

pub fn on_window_event<R: Runtime>(window: &Window<R>, event: &WindowEvent) {
    let WindowEvent::CloseRequested { api, .. } = event else {
        return;
    };
    let file = match window.state::<Unsaved>().on_close() {
        OnClose::Close => return,
        OnClose::Wait => {
            api.prevent_close();
            return;
        }
        OnClose::Ask(file) => file,
    };
    api.prevent_close();
    let asked = window.clone();
    window
        .dialog()
        .message(format!(
            "{file} has unsaved changes. They will be lost if you close DevLab."
        ))
        .title("Close without saving?")
        .kind(MessageDialogKind::Warning)
        .parent(window)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Close without saving".to_string(),
            "Keep DevLab open".to_string(),
        ))
        .show(move |close| {
            asked.state::<Unsaved>().answered();
            if close {
                if let Err(error) = asked.destroy() {
                    eprintln!("failed to close the window: {error}");
                }
            }
        });
}

/// "Quit" in the menu. Unlike the system's own item, it closes the window, so it asks too.
pub fn quit<R: Runtime>(app: &AppHandle<R>) {
    for window in app.webview_windows().values() {
        if let Err(error) = window.close() {
            eprintln!("failed to close the window: {error}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn asks_once_and_only_with_unsaved_changes() {
        let unsaved = Unsaved::default();
        assert_eq!(unsaved.on_close(), OnClose::Close);

        unsaved.set(Some("notes.md".into()));
        assert_eq!(unsaved.on_close(), OnClose::Ask("notes.md".into()));
        assert_eq!(unsaved.on_close(), OnClose::Wait);
        unsaved.answered();
        assert_eq!(unsaved.on_close(), OnClose::Ask("notes.md".into()));

        unsaved.set(None);
        assert_eq!(unsaved.on_close(), OnClose::Close);
    }

    #[test]
    fn cleans_up_the_name() {
        assert_eq!(readable("src/a b.md"), "src/a b.md");
        assert_eq!(readable("a\n\nSaved.\u{202e}x\u{200b}"), "aSaved.x");
        assert_eq!(readable(" \n"), "A file");
        assert_eq!(readable(&"x".repeat(500)).len(), MAX_NAME_CHARS);
    }
}
