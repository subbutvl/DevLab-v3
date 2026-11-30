//! Editors and terminals the user adds (ADR-0007 §7).
//!
//! Rust owns the list (`apps.json`), like the scan roots. A program can only be added by
//! choosing it in the native file picker and confirming the exact command in a native
//! dialog (`apps_add_custom`). If the webview could save commands by itself, it could run
//! any program.

#[cfg(not(windows))]
use super::builtin;
use super::{program_dir, AppKind, Plan};
use crate::error::{AppError, AppResult, ErrorCode};
use crate::security::{json_file, paths};
use serde::{Deserialize, Serialize};
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

/// Replaced with the project's folder. It always stays inside one argument.
pub const PATH_PLACEHOLDER: &str = "{path}";

// Small enough that the confirmation always fits on the screen.
const MAX_APPS: usize = 20;
const MAX_LABEL_CHARS: usize = 40;
const MAX_ARGS: usize = 8;
const MAX_ARG_CHARS: usize = 120;

/// These run text as commands, so a folder name in their arguments could run something.
/// They start in the project's folder anyway.
const SHELLS: &[&str] = &[
    "bash",
    "cmd",
    "conhost",
    "cscript",
    "dash",
    "explorer",
    "fish",
    "ksh",
    "mshta",
    "nu",
    "openconsole",
    "osascript",
    "powershell",
    "powershell_ise",
    "pwsh",
    "rundll32",
    "sh",
    "tcsh",
    "windowsterminal",
    "wscript",
    "wsl",
    "wt",
    "zsh",
];

/// What the webview sends. The program comes from the native picker.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewApp {
    pub kind: AppKind,
    pub label: String,
    /// One entry per argument.
    pub args: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomApp {
    pub id: String,
    pub label: String,
    pub kind: AppKind,
    /// Canonical absolute path.
    pub program: PathBuf,
    pub args: Vec<String>,
}

/// Control characters, and characters that change the text direction or are invisible.
/// They could make the confirmation show a different command.
fn is_deceptive(c: char) -> bool {
    c.is_control()
        || matches!(c,
            '\u{00AD}' | '\u{061C}' | '\u{115F}' | '\u{1160}' | '\u{180E}'
            | '\u{200B}'..='\u{200F}' | '\u{2028}'..='\u{202E}' | '\u{2060}'..='\u{206F}'
            | '\u{3164}' | '\u{FEFF}' | '\u{FFA0}')
}

impl NewApp {
    /// Trims the name and checks everything that doesn't depend on the program.
    pub fn validate(mut self) -> AppResult<Self> {
        self.label = self.label.trim().to_string();
        if self.label.is_empty() || self.label.chars().count() > MAX_LABEL_CHARS {
            return Err(AppError::invalid_input(format!(
                "Use a name of 1 to {MAX_LABEL_CHARS} characters."
            )));
        }
        if self.args.len() > MAX_ARGS {
            return Err(AppError::invalid_input(format!(
                "Use at most {MAX_ARGS} arguments."
            )));
        }
        for arg in &self.args {
            if arg.trim().is_empty() || arg.chars().count() > MAX_ARG_CHARS {
                return Err(AppError::invalid_input(format!(
                    "Each argument needs 1 to {MAX_ARG_CHARS} characters."
                )));
            }
        }
        let deceptive = |text: &String| text.chars().any(is_deceptive);
        if deceptive(&self.label) || self.args.iter().any(deceptive) {
            return Err(AppError::invalid_input(
                "The name and arguments can't contain invisible or control characters.",
            ));
        }
        if self.kind == AppKind::Editor && !uses_path(&self.args) {
            return Err(AppError::invalid_input(format!(
                "An editor needs {PATH_PLACEHOLDER} in one of its arguments."
            )));
        }
        Ok(self)
    }

    /// Combines this with the chosen program, after checking both.
    pub fn with_program(self, program: &Path, roots: &[PathBuf]) -> AppResult<CustomApp> {
        let new = self.validate()?;
        let app = CustomApp {
            id: format!("custom-{}", uuid::Uuid::new_v4()),
            label: new.label,
            kind: new.kind,
            program: paths::resolve(program)?,
            args: new.args,
        };
        app.check(roots)?;
        Ok(app)
    }
}

fn uses_path(args: &[String]) -> bool {
    args.iter().any(|arg| arg.contains(PATH_PLACEHOLDER))
}

fn is_mac_app(program: &Path) -> bool {
    cfg!(target_os = "macos")
        && program
            .extension()
            .is_some_and(|extension| extension.eq_ignore_ascii_case("app"))
        && program.is_dir()
}

impl CustomApp {
    /// Checked when the app is added and again before every launch.
    fn check(&self, roots: &[PathBuf]) -> AppResult<()> {
        let refuse = |message: &str| {
            Err(AppError::invalid_input(message).with_detail(self.program.display().to_string()))
        };

        if !self.program.exists() {
            return Err(AppError::new(
                ErrorCode::LaunchFailed,
                format!("The program for {} is gone.", self.label),
            )
            .with_detail(self.program.display().to_string()));
        }
        // It may have been replaced by a link to another program.
        let resolved = paths::resolve(&self.program)?;
        if !(paths::is_within(&resolved, &self.program)
            && paths::is_within(&self.program, &resolved))
        {
            return refuse("This program now points somewhere else. Remove it and add it again.");
        }
        if !self.program.is_file() && !is_mac_app(&self.program) {
            return refuse("Choose a program.");
        }
        let name = self.program.display().to_string();
        if name.chars().any(is_deceptive) {
            return refuse("The program's path contains invisible or control characters.");
        }
        // Scripts are run by a shell, which would read special characters in the path.
        let extension = self.program.extension().unwrap_or_default();
        if cfg!(windows) && !extension.eq_ignore_ascii_case("exe") {
            return refuse("Choose an .exe file. Scripts and shortcuts aren't supported.");
        }
        // Anything that changes a project, such as `git pull`, could replace the program.
        if roots
            .iter()
            .any(|root| paths::is_within(&self.program, root))
        {
            return refuse("Choose a program outside your scan folders.");
        }
        let stem = self
            .program
            .file_stem()
            .unwrap_or_default()
            .to_string_lossy()
            .to_lowercase();
        if SHELLS.contains(&stem.as_str()) && uses_path(&self.args) {
            return refuse(
                "Shells can't use {path}, because a folder's name could run commands. They already start in the project's folder.",
            );
        }
        Ok(())
    }

    pub fn plan(&self, dir: &Path, roots: &[PathBuf]) -> AppResult<Plan> {
        self.check(roots)?;
        let args: Vec<OsString> = self.args.iter().map(|arg| fill_in(arg, dir)).collect();
        let cwd = match self.kind {
            AppKind::Editor => program_dir(&self.program),
            AppKind::Terminal => dir.to_path_buf(),
        };
        #[cfg(not(windows))]
        if is_mac_app(&self.program) {
            return Ok(mac_app_plan(&self.program, &self.args, args, cwd));
        }
        Ok(Plan {
            program: self.program.clone(),
            args,
            cwd,
            // Programs without a console ignore this.
            new_console: true,
            wait: false,
        })
    }

    /// One line, for Settings.
    pub fn display(&self) -> String {
        let mut text = self.program.display().to_string();
        for arg in &self.args {
            text.push(' ');
            if arg.contains(' ') {
                text.push_str(&format!("\"{arg}\""));
            } else {
                text.push_str(arg);
            }
        }
        text
    }

    /// The text of the native confirmation. Each argument has its own numbered line, so
    /// spaces can't hide where one ends.
    pub fn confirmation(&self) -> String {
        let kind = match self.kind {
            AppKind::Editor => "editor",
            AppKind::Terminal => "terminal",
        };
        let mut text = format!(
            "Allow DevLab to start this program as a custom {kind} called \"{}\"?\n\n{}\n\n",
            self.label,
            self.program.display()
        );
        if self.args.is_empty() {
            text.push_str("It gets no arguments.");
        } else {
            text.push_str("Arguments:");
            for (index, arg) in self.args.iter().enumerate() {
                text.push_str(&format!("\n{}.  {arg}", index + 1));
            }
            if uses_path(&self.args) {
                text.push_str("\n\n{path} becomes the project's folder.");
            }
        }
        text.push_str("\n\nOnly allow this if you are adding it yourself right now.");
        text
    }
}

/// Works on `OsString`s, so it's also right for paths that aren't valid Unicode.
fn fill_in(arg: &str, dir: &Path) -> OsString {
    let mut result = OsString::new();
    for (index, part) in arg.split(PATH_PLACEHOLDER).enumerate() {
        if index > 0 {
            result.push(dir);
        }
        result.push(part);
    }
    result
}

/// App bundles are folders, so macOS starts them with `open`.
#[cfg(not(windows))]
fn mac_app_plan(program: &Path, template: &[String], args: Vec<OsString>, cwd: PathBuf) -> Plan {
    let only_path = template.len() == 1 && template.iter().all(|arg| arg == PATH_PLACEHOLDER);
    let mut open_args: Vec<OsString> = if only_path {
        vec!["-a".into(), program.into()]
    } else {
        // `--args` passes the rest to the app; only a new instance gets them.
        vec!["-n".into(), "-a".into(), program.into(), "--args".into()]
    };
    open_args.extend(args);
    Plan {
        program: PathBuf::from(builtin::OPEN),
        args: open_args,
        cwd,
        new_console: false,
        wait: true,
    }
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct AppsFile {
    version: u32,
    apps: Vec<CustomApp>,
}

const FILE_VERSION: u32 = 1;

/// Thread-safe list of custom apps, backed by `apps.json`.
pub struct CustomApps {
    file: PathBuf,
    apps: Mutex<Vec<CustomApp>>,
}

impl CustomApps {
    pub fn load(file: PathBuf) -> Self {
        let apps = json_file::load::<AppsFile>(&file).apps;
        Self {
            file,
            apps: Mutex::new(apps),
        }
    }

    pub fn list(&self) -> AppResult<Vec<CustomApp>> {
        Ok(self.lock()?.clone())
    }

    /// Checked before the dialogs open, so the user isn't asked for nothing.
    pub fn ensure_space(&self) -> AppResult<()> {
        if self.lock()?.len() < MAX_APPS {
            return Ok(());
        }
        Err(AppError::invalid_input(format!(
            "You can add up to {MAX_APPS} programs. Remove one first."
        )))
    }

    /// Only call this after the user has confirmed `app`.
    pub fn add(&self, app: CustomApp) -> AppResult<()> {
        self.ensure_space()?;
        let mut apps = self.lock()?;
        let mut next = apps.clone();
        next.push(app);
        self.replace(&mut apps, next)
    }

    pub fn remove(&self, id: &str) -> AppResult<()> {
        let mut apps = self.lock()?;
        let next: Vec<CustomApp> = apps.iter().filter(|app| app.id != id).cloned().collect();
        if next.len() == apps.len() {
            return Err(AppError::not_found("This program was already removed.").with_detail(id));
        }
        self.replace(&mut apps, next)
    }

    pub fn clear(&self) -> AppResult<()> {
        let mut apps = self.lock()?;
        self.replace(&mut apps, Vec::new())
    }

    fn replace(
        &self,
        apps: &mut MutexGuard<'_, Vec<CustomApp>>,
        next: Vec<CustomApp>,
    ) -> AppResult<()> {
        let body = AppsFile {
            version: FILE_VERSION,
            apps: next,
        };
        json_file::save(&self.file, &body)?;
        **apps = body.apps;
        Ok(())
    }

    fn lock(&self) -> AppResult<MutexGuard<'_, Vec<CustomApp>>> {
        self.apps
            .lock()
            .map_err(|_| AppError::new(ErrorCode::Io, "The list of programs is unavailable."))
    }
}

#[cfg(test)]
#[path = "custom_tests.rs"]
mod tests;
