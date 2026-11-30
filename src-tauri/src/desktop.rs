//! The global shortcut, the tray icon and hiding the window (SPEC-phase-2.md §8). All are
//! off by default. Rust keeps these settings (`desktop.json`), because they apply before
//! the webview has loaded. The webview can't use the tray or the shortcut plugin itself.
//!
//! Everything here runs on the main thread, so a lock never waits for it.

use crate::error::{AppError, AppResult, ErrorCode};
use crate::menu;
use crate::security::json_file;
use crate::security::text::readable;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};
use tauri::menu::{IsMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Wry};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

/// Sent with a project id when it's chosen in the tray menu (`src/lib/ipc/desktop.ts`).
pub const OPEN_PROJECT_EVENT: &str = "tray://open-project";

const TRAY_ID: &str = "main";
const OPEN_ID: &str = "tray-open";
const PROJECT_PREFIX: &str = "tray-project:";
/// In each group of the tray menu.
const MAX_PROJECTS: usize = 10;
const MAX_NAME_CHARS: usize = 60;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// For example "Control+Shift+Space".
    pub shortcut: Option<String>,
    pub tray: bool,
    /// Closing the window only hides it. Needs the tray icon.
    pub keep_running: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopState {
    #[serde(flatten)]
    settings: Settings,
    /// Why the saved shortcut doesn't work now, or None.
    shortcut_problem: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct TrayProject {
    id: String,
    name: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct TrayProjects {
    pinned: Vec<TrayProject>,
    recent: Vec<TrayProject>,
}

#[derive(Debug, Default)]
struct Inner {
    settings: Settings,
    shortcut_problem: Option<String>,
    projects: TrayProjects,
}

#[derive(Debug)]
pub struct Desktop {
    file: PathBuf,
    inner: Mutex<Inner>,
    quitting: AtomicBool,
}

impl Desktop {
    pub fn load(file: PathBuf) -> Self {
        let settings = json_file::load::<Settings>(&file);
        Self {
            file,
            inner: Mutex::new(Inner {
                settings,
                ..Inner::default()
            }),
            quitting: AtomicBool::new(false),
        }
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn settings(&self) -> Settings {
        self.lock().settings.clone()
    }

    /// Saves before anything changes in memory.
    fn save(&self, settings: Settings) -> AppResult<()> {
        json_file::save(&self.file, &settings)?;
        self.lock().settings = settings;
        Ok(())
    }

    pub fn state(&self) -> DesktopState {
        let inner = self.lock();
        DesktopState {
            settings: inner.settings.clone(),
            shortcut_problem: inner.shortcut_problem.clone(),
        }
    }

    /// The next close request quits, also if closing normally hides the window.
    pub fn start_quit(&self) {
        self.quitting.store(true, Ordering::SeqCst);
    }

    /// Whether this close request should only hide the window. A hidden window needs a tray
    /// icon that really exists: without it, nobody could get the window back.
    pub fn should_hide(&self, has_tray: bool) -> bool {
        let quitting = self.quitting.swap(false, Ordering::SeqCst);
        let settings = self.settings();
        !quitting && has_tray && settings.tray && settings.keep_running
    }
}

pub fn has_tray(app: &AppHandle) -> bool {
    app.tray_by_id(TRAY_ID).is_some()
}

/// At the start. Problems don't stop DevLab, and the settings stay.
pub fn apply(app: &AppHandle) {
    let desktop = app.state::<Desktop>();
    let settings = desktop.settings();
    if let Some(text) = &settings.shortcut {
        let result = parse_shortcut(text).and_then(|shortcut| register(app, shortcut));
        desktop.lock().shortcut_problem = result.err().map(|error| error.message);
    }
    if settings.tray {
        if let Err(error) = show_tray(app) {
            eprintln!("failed to show the tray icon: {error}");
        }
    }
}

/// Shows the window, wherever it is.
pub fn show_window(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let result = window
        .show()
        .and_then(|()| window.unminimize())
        .and_then(|()| window.set_focus());
    if let Err(error) = result {
        eprintln!("failed to show the window: {error}");
    }
}

/// A global shortcut takes its keys away from every other program. With fewer than two
/// modifiers, that could be Ctrl+C.
fn parse_shortcut(text: &str) -> AppResult<Shortcut> {
    let shortcut: Shortcut = text
        .parse()
        .map_err(|_| AppError::invalid_input("DevLab can't use this key in a shortcut."))?;
    let modifiers = [
        Modifiers::CONTROL,
        Modifiers::ALT,
        Modifiers::SHIFT,
        Modifiers::SUPER,
    ];
    let count = modifiers
        .into_iter()
        .filter(|modifier| shortcut.mods.contains(*modifier))
        .count();
    if count < 2 {
        return Err(AppError::invalid_input(
            "Use at least two of Ctrl, Alt, Shift and Cmd or Win, so it doesn't replace a shortcut that other programs need.",
        ));
    }
    Ok(shortcut)
}

fn register(app: &AppHandle, shortcut: Shortcut) -> AppResult<()> {
    app.global_shortcut()
        .on_shortcut(shortcut, |app, _, event| {
            if event.state == ShortcutState::Pressed {
                show_window(app);
                if let Err(error) = app.emit(menu::MENU_EVENT, "palette") {
                    eprintln!("failed to open the palette: {error}");
                }
            }
        })
        .map_err(|error| {
            AppError::new(
                ErrorCode::Conflict,
                "This shortcut doesn't work. Another program probably uses it.",
            )
            .with_detail(error.to_string())
        })
}

fn unregister(app: &AppHandle, shortcut: Shortcut) {
    if !app.global_shortcut().is_registered(shortcut) {
        return;
    }
    if let Err(error) = app.global_shortcut().unregister(shortcut) {
        eprintln!("failed to turn off a shortcut: {error}");
    }
}

/// None turns it off. If the new one doesn't work, the old one stays.
pub fn set_shortcut(app: &AppHandle, text: Option<String>) -> AppResult<()> {
    let desktop = app.state::<Desktop>();
    let settings = desktop.settings();
    let old = settings
        .shortcut
        .as_deref()
        .and_then(|old| parse_shortcut(old).ok());
    let new = text.as_deref().map(parse_shortcut).transpose()?;

    let added = new.filter(|new| !app.global_shortcut().is_registered(*new));
    if let Some(shortcut) = added {
        register(app, shortcut)?;
    }
    let next = Settings {
        shortcut: text,
        ..settings
    };
    if let Err(error) = desktop.save(next) {
        if let Some(shortcut) = added {
            unregister(app, shortcut);
        }
        return Err(error);
    }
    if let Some(old) = old.filter(|old| Some(*old) != new) {
        unregister(app, old);
    }
    desktop.lock().shortcut_problem = None;
    Ok(())
}

pub fn set_tray(app: &AppHandle, tray: bool, keep_running: bool) -> AppResult<()> {
    let desktop = app.state::<Desktop>();
    let failed = |error: tauri::Error| {
        AppError::new(ErrorCode::Io, "Couldn't show the tray icon.").with_detail(error.to_string())
    };
    let had_tray = has_tray(app);
    if tray {
        show_tray(app).map_err(failed)?;
    }
    let next = Settings {
        tray,
        keep_running: tray && keep_running,
        ..desktop.settings()
    };
    if let Err(error) = desktop.save(next) {
        if !had_tray {
            app.remove_tray_by_id(TRAY_ID);
        }
        return Err(error);
    }
    if !tray {
        app.remove_tray_by_id(TRAY_ID);
    }
    Ok(())
}

/// Remembers the projects also without a tray icon, for when it's turned on.
pub fn set_projects(app: &AppHandle, projects: TrayProjects) -> AppResult<()> {
    app.state::<Desktop>().lock().projects = TrayProjects {
        pinned: checked(projects.pinned)?,
        recent: checked(projects.recent)?,
    };
    let failed = |error: tauri::Error| {
        AppError::new(ErrorCode::Io, "Couldn't update the tray menu.")
            .with_detail(error.to_string())
    };
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let menu = tray_menu(app).map_err(failed)?;
        tray.set_menu(Some(menu)).map_err(failed)?;
    }
    Ok(())
}

/// "Reset all data": turns everything off.
pub fn reset(app: &AppHandle) -> AppResult<()> {
    set_projects(app, TrayProjects::default())?;
    set_shortcut(app, None)?;
    set_tray(app, false, false)
}

fn checked(projects: Vec<TrayProject>) -> AppResult<Vec<TrayProject>> {
    let valid_id = |id: &str| {
        (1..=64).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
    };
    if projects.len() > MAX_PROJECTS || projects.iter().any(|project| !valid_id(&project.id)) {
        return Err(AppError::invalid_input("Invalid projects for the tray."));
    }
    Ok(projects
        .into_iter()
        .map(|TrayProject { id, name }| TrayProject {
            id,
            name: menu_text(&name),
        })
        .collect())
}

/// A single `&` would underline the next letter instead of being shown.
fn menu_text(name: &str) -> String {
    let safe = readable(name, MAX_NAME_CHARS).replace('&', "&&");
    if safe.trim().is_empty() {
        "Project".to_string()
    } else {
        safe
    }
}

fn tray_menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let projects = app.state::<Desktop>().lock().projects.clone();
    let menu = Menu::new(app)?;
    for (title, group) in [("Pinned", &projects.pinned), ("Recent", &projects.recent)] {
        if group.is_empty() {
            continue;
        }
        menu.append(&MenuItem::new(app, title, false, None::<&str>)?)?;
        for TrayProject { id, name } in group {
            let id = format!("{PROJECT_PREFIX}{id}");
            menu.append(&MenuItem::with_id(app, id, name, true, None::<&str>)?)?;
        }
        menu.append(&PredefinedMenuItem::separator(app)?)?;
    }
    let open = MenuItem::with_id(app, OPEN_ID, "Open DevLab", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, menu::QUIT_ID, "Quit", true, None::<&str>)?;
    let items: [&dyn IsMenuItem<Wry>; 2] = [&open, &quit];
    menu.append_items(&items)?;
    Ok(menu)
}

/// Does nothing if it's already shown.
fn show_tray(app: &AppHandle) -> tauri::Result<()> {
    if has_tray(app) {
        return Ok(());
    }
    let mut tray = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("DevLab")
        .menu(&tray_menu(app)?)
        // On Windows, a left click opens DevLab. On macOS, menus open with any click.
        .show_menu_on_left_click(cfg!(target_os = "macos"))
        .on_tray_icon_event(|tray, event| {
            let clicked = matches!(
                event,
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
            );
            if clicked && !cfg!(target_os = "macos") {
                show_window(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

/// Handles the tray's own items. "Quit" is the same as in the app's menu. Returns false
/// for other items.
pub fn on_menu_event(app: &AppHandle, id: &str) -> bool {
    if id == OPEN_ID {
        show_window(app);
        return true;
    }
    let Some(project) = id.strip_prefix(PROJECT_PREFIX) else {
        return false;
    };
    show_window(app);
    if let Err(error) = app.emit(OPEN_PROJECT_EVENT, project) {
        eprintln!("failed to open a project from the tray: {error}");
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shortcuts_need_two_modifiers() {
        for good in [
            "Control+Shift+Space",
            "Alt+Shift+KeyD",
            "Control+Alt+Digit1",
            "Super+Shift+F5",
            "Control+Alt+Shift+Super+ArrowUp",
        ] {
            assert!(parse_shortcut(good).is_ok(), "{good}");
        }
        for bad in [
            "",
            "KeyC",
            "Control+KeyC",
            "Super+KeyV",
            "Alt+F4",
            "Shift+KeyA",
            "F5",
            "Control+Control+KeyC",
            "Control+Shift",
            "Control+Shift+Nothing",
            "Control+Shift+KeyA+KeyB",
            "+",
            "Control++",
        ] {
            let error = parse_shortcut(bad).unwrap_err();
            assert_eq!(error.code, ErrorCode::InvalidInput, "{bad}");
        }
    }

    /// The same list as in `src/core/shortcut.ts`.
    #[test]
    fn every_key_that_can_be_chosen_works() {
        let letters = ('A'..='Z').map(|c| format!("Key{c}"));
        let digits = (0..=9).map(|n| format!("Digit{n}"));
        let function = (1..=12).map(|n| format!("F{n}"));
        let others = [
            "Space",
            "ArrowUp",
            "ArrowDown",
            "ArrowLeft",
            "ArrowRight",
            "Home",
            "End",
            "PageUp",
            "PageDown",
            "Insert",
            "Delete",
            "Minus",
            "Equal",
            "BracketLeft",
            "BracketRight",
            "Backslash",
            "Semicolon",
            "Quote",
            "Comma",
            "Period",
            "Slash",
            "Backquote",
        ];
        let others = others.map(str::to_string);
        for key in letters.chain(digits).chain(function).chain(others) {
            let text = format!("Control+Shift+{key}");
            assert!(parse_shortcut(&text).is_ok(), "{text}");
        }
    }

    #[test]
    fn only_hides_if_the_window_can_come_back() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("desktop.json");
        let desktop = Desktop::load(file.clone());
        assert_eq!(desktop.settings(), Settings::default());
        assert!(!desktop.should_hide(true)); // off by default

        let on = Settings {
            shortcut: Some("Control+Shift+Space".into()),
            tray: true,
            keep_running: true,
        };
        desktop.save(on.clone()).unwrap();
        assert!(desktop.should_hide(true));
        assert!(!desktop.should_hide(false)); // the icon couldn't be shown

        // "Quit" quits, but only that time: the question about unsaved changes can stop it.
        desktop.start_quit();
        assert!(!desktop.should_hide(true));
        assert!(desktop.should_hide(true));

        assert_eq!(Desktop::load(file.clone()).settings(), on);
        std::fs::write(&file, r#"{"tray":true}"#).unwrap();
        assert!(!Desktop::load(file.clone()).should_hide(true));
        std::fs::write(&file, "not json").unwrap();
        assert_eq!(Desktop::load(file).settings(), Settings::default());
    }

    #[test]
    fn checks_the_projects_for_the_menu() {
        let project = |id: &str, name: &str| TrayProject {
            id: id.into(),
            name: name.into(),
        };
        let names = |list: Vec<TrayProject>| list.into_iter().map(|p| p.name).collect::<Vec<_>>();
        let found = checked(vec![
            project("a-1", "R&D"),
            project("b", "x\n\u{202e}y"),
            project("c", " "),
        ]);
        assert_eq!(names(found.unwrap()), ["R&&D", "xy", "Project"]);
        for id in ["", "a b", "../x", "ü", &"x".repeat(65)] {
            assert!(checked(vec![project(id, "x")]).is_err(), "{id}");
        }
        assert!(checked(vec![project("a", "x"); MAX_PROJECTS + 1]).is_err());
    }
}
