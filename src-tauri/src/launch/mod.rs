//! Opens projects in editors, terminals and the file manager (SPEC-phase-1.md §9).
//!
//! A folder name can be an attack: Windows Terminal starts a new command at every `;`,
//! even inside an argument, so `wt -d <path>` with a folder named `x;calc` runs `calc`.
//! `cmd` treats `&` and `%` in a similar way. So:
//! - programs are started directly by their absolute path, never through a shell or a
//!   `.cmd` / `.bat` file;
//! - terminals start *in* the folder, and the path is never one of their arguments;
//! - editors get the path as one separate argument;
//! - custom programs are limited further (see [`custom`]).

pub mod builtin;
pub mod custom;

use crate::error::{AppError, AppResult, ErrorCode};
use serde::{Deserialize, Serialize};
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AppKind {
    Editor,
    Terminal,
}

/// An editor or terminal, as shown in Settings.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub id: String,
    pub label: String,
    pub kind: AppKind,
    pub custom: bool,
    pub installed: bool,
    /// The program and its arguments, for display only. Null if it isn't installed.
    pub command: Option<String>,
}

/// Exactly what will be started.
#[derive(Debug, PartialEq, Eq)]
pub struct Plan {
    /// Always absolute.
    pub program: PathBuf,
    pub args: Vec<OsString>,
    pub cwd: PathBuf,
    /// Windows: give console programs a window of their own.
    pub new_console: bool,
    /// Wait for the program and report its errors (macOS `open`).
    pub wait: bool,
}

/// Editors start in their own folder, so nothing is loaded from the project's folder.
fn program_dir(program: &Path) -> PathBuf {
    program
        .parent()
        .map_or_else(std::env::temp_dir, Path::to_path_buf)
}

/// Everything DevLab can launch on this system. Looks for programs on disk: call it off
/// the main thread.
pub fn list(custom: &[custom::CustomApp]) -> Vec<AppInfo> {
    let builtin = builtin::all().into_iter().map(|app| {
        let program = (app.find)();
        AppInfo {
            id: app.id.to_string(),
            label: app.label.to_string(),
            kind: app.kind,
            custom: false,
            installed: program.is_some(),
            command: program.map(|program| program.display().to_string()),
        }
    });
    let custom = custom.iter().map(|app| AppInfo {
        id: app.id.clone(),
        label: app.label.clone(),
        kind: app.kind,
        custom: true,
        installed: app.program.exists(),
        command: Some(app.display()),
    });
    builtin.chain(custom).collect()
}

/// Works out how to open `dir` (canonical and allowed) in the app with this id and kind.
pub fn plan(
    kind: AppKind,
    id: &str,
    dir: &Path,
    custom: &[custom::CustomApp],
    roots: &[PathBuf],
) -> AppResult<Plan> {
    if let Some(app) = custom.iter().find(|app| app.id == id && app.kind == kind) {
        return app.plan(dir, roots);
    }
    let app = builtin::all()
        .into_iter()
        .find(|app| app.id == id && app.kind == kind)
        .ok_or_else(|| AppError::not_found("DevLab doesn't know this app.").with_detail(id))?;
    let program = (app.find)().ok_or_else(|| {
        AppError::new(
            ErrorCode::LaunchFailed,
            format!("{} isn't installed.", app.label),
        )
    })?;
    Ok(app.style.plan(program, dir))
}

fn start_failed(program: &Path, detail: impl Into<String>) -> AppError {
    AppError::new(
        ErrorCode::LaunchFailed,
        format!("Couldn't start {}.", program.display()),
    )
    .with_detail(detail)
}

/// Starts the program. It keeps running when DevLab closes.
pub fn start(plan: &Plan) -> AppResult<()> {
    let mut command = Command::new(&plan.program);
    command.args(&plan.args).current_dir(&plan.cwd);
    // Set when DevLab itself is started from VS Code. It would break Electron editors.
    command.env_remove("ELECTRON_RUN_AS_NODE");

    #[cfg(windows)]
    if plan.new_console {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0000_0010); // CREATE_NEW_CONSOLE
    }

    if plan.wait {
        let output = command
            .output()
            .map_err(|error| start_failed(&plan.program, error.to_string()))?;
        if output.status.success() {
            return Ok(());
        }
        let message = String::from_utf8_lossy(&output.stderr);
        return Err(start_failed(&plan.program, message.trim()));
    }
    spawn(command, &plan.program)
}

fn spawn(mut command: Command, program: &Path) -> AppResult<()> {
    let mut child = command
        .spawn()
        .map_err(|error| start_failed(program, error.to_string()))?;
    // Collect the exit status, so finished programs don't stay behind as zombies on macOS.
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

/// Shows a file or folder in Explorer or Finder, without opening it. `path` must be
/// canonical, and allowed or DevLab's own.
#[cfg(windows)]
pub fn reveal(path: &Path) -> AppResult<()> {
    use std::os::windows::process::CommandExt;
    let program = builtin::system_root().join("explorer.exe");
    let mut command = Command::new(&program);
    command
        .raw_arg(reveal_argument(path))
        .current_dir(program_dir(&program));
    // Explorer's exit code says nothing about success.
    spawn(command, &program)
}

/// Explorer has its own parser: it needs these exact quotes, and splits at commas outside
/// them. A Windows path can't contain a quote.
#[cfg(windows)]
fn reveal_argument(path: &Path) -> OsString {
    let mut argument = OsString::from("/select,\"");
    argument.push(path);
    argument.push("\"");
    argument
}

#[cfg(not(windows))]
pub fn reveal(path: &Path) -> AppResult<()> {
    let program = PathBuf::from(builtin::OPEN);
    start(&Plan {
        cwd: program_dir(&program),
        program,
        args: vec!["-R".into(), path.into()],
        new_console: false,
        wait: true,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_unknown_apps_and_the_wrong_kind() {
        let dir = std::env::temp_dir();
        for (kind, id) in [
            (AppKind::Editor, "nope"),
            (AppKind::Editor, ""),
            (AppKind::Editor, "../evil.exe"),
            (AppKind::Editor, r"C:\Windows\System32\calc.exe"),
            (AppKind::Terminal, "vscode"),
        ] {
            let error = plan(kind, id, &dir, &[], &[]).unwrap_err();
            assert_eq!(error.code, ErrorCode::NotFound, "{id}");
        }
    }

    #[test]
    fn lists_each_builtin_app_once_with_an_absolute_path() {
        let apps = list(&[]);
        let mut ids: Vec<&str> = apps.iter().map(|app| app.id.as_str()).collect();
        ids.sort_unstable();
        ids.dedup();
        assert_eq!(ids.len(), apps.len());
        for app in &apps {
            assert_eq!(app.installed, app.command.is_some());
            if let Some(command) = &app.command {
                assert!(Path::new(command).is_absolute(), "{command}");
            }
        }
        // Every system comes with at least one terminal.
        assert!(apps
            .iter()
            .any(|app| app.kind == AppKind::Terminal && app.installed));
    }

    #[test]
    fn reports_a_program_that_cannot_start() {
        let dir = tempfile::tempdir().unwrap();
        let error = start(&Plan {
            program: dir.path().join("missing.exe"),
            args: vec![],
            cwd: dir.path().to_path_buf(),
            new_console: false,
            wait: false,
        })
        .unwrap_err();
        assert_eq!(error.code, ErrorCode::LaunchFailed);
    }

    #[cfg(windows)]
    #[test]
    fn reveal_quotes_paths_that_contain_commas() {
        assert_eq!(
            reveal_argument(Path::new(r"C:\a,b\c d")),
            r#"/select,"C:\a,b\c d""#
        );
    }
}
