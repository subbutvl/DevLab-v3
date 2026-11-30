//! The editors and terminals DevLab knows, and where to find them. Programs are looked up
//! again for every launch, so an update or uninstall is noticed.

use super::{program_dir, AppKind, Plan};
use std::path::{Path, PathBuf};

pub struct Builtin {
    pub id: &'static str,
    pub label: &'static str,
    pub kind: AppKind,
    /// Returns an absolute path.
    pub find: fn() -> Option<PathBuf>,
    pub style: Style,
}

/// How a program is told which folder to open.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Style {
    /// The folder is the only argument.
    #[cfg(windows)]
    Argument,
    /// Starts in the folder; `.` tells Windows Terminal to stay there.
    #[cfg(windows)]
    WindowsTerminal,
    /// A shell that starts in the folder, in a console window of its own.
    #[cfg(windows)]
    Console,
    /// `open -a <app> <folder>`. The path is absolute, so it can't be read as an option.
    #[cfg(not(windows))]
    MacApp,
}

impl Style {
    pub fn plan(self, program: PathBuf, dir: &Path) -> Plan {
        match self {
            #[cfg(windows)]
            Self::Argument => Plan {
                cwd: program_dir(&program),
                program,
                args: vec![dir.into()],
                new_console: false,
                wait: false,
            },
            #[cfg(windows)]
            Self::WindowsTerminal => Plan {
                program,
                args: vec!["-d".into(), ".".into()],
                cwd: dir.to_path_buf(),
                new_console: false,
                wait: false,
            },
            #[cfg(windows)]
            Self::Console => Plan {
                program,
                args: vec![],
                cwd: dir.to_path_buf(),
                new_console: true,
                wait: false,
            },
            #[cfg(not(windows))]
            Self::MacApp => {
                let open = PathBuf::from(OPEN);
                Plan {
                    cwd: program_dir(&open),
                    program: open,
                    args: vec!["-a".into(), program.into(), dir.into()],
                    new_console: false,
                    wait: true,
                }
            }
        }
    }
}

#[cfg(windows)]
pub use windows::{all, system_root};

#[cfg(windows)]
mod windows {
    use super::{AppKind, Builtin, Style};
    use std::path::{Path, PathBuf};

    pub fn all() -> Vec<Builtin> {
        use AppKind::{Editor, Terminal};
        let app = |id, label, kind, style, find| Builtin {
            id,
            label,
            kind,
            find,
            style,
        };
        // In order of preference: the first one found is the default.
        vec![
            app("vscode", "VS Code", Editor, Style::Argument, find_vscode),
            app("cursor", "Cursor", Editor, Style::Argument, find_cursor),
            app(
                "visual-studio",
                "Visual Studio",
                Editor,
                Style::Argument,
                find_visual_studio,
            ),
            app("rider", "Rider", Editor, Style::Argument, || {
                find_jetbrains("rider", "rider64.exe")
            }),
            app("webstorm", "WebStorm", Editor, Style::Argument, || {
                find_jetbrains("webstorm", "webstorm64.exe")
            }),
            app(
                "windows-terminal",
                "Windows Terminal",
                Terminal,
                Style::WindowsTerminal,
                || first([app_alias("wt.exe")]),
            ),
            app(
                "powershell",
                "PowerShell",
                Terminal,
                Style::Console,
                find_powershell,
            ),
            app("cmd", "Command Prompt", Terminal, Style::Console, || {
                first([Some(system_root().join(r"System32\cmd.exe"))])
            }),
        ]
    }

    pub fn system_root() -> PathBuf {
        env_dir("SystemRoot").unwrap_or_else(|| PathBuf::from(r"C:\Windows"))
    }

    fn env_dir(name: &str) -> Option<PathBuf> {
        std::env::var_os(name)
            .map(PathBuf::from)
            .filter(|path| path.is_absolute())
    }

    fn in_env_dir(name: &str, rest: &str) -> Option<PathBuf> {
        env_dir(name).map(|dir| dir.join(rest))
    }

    /// Store apps such as Windows Terminal are started through an alias. Following it
    /// fails, so `exists()` would say that it's missing.
    fn app_alias(name: &str) -> Option<PathBuf> {
        in_env_dir("LOCALAPPDATA", r"Microsoft\WindowsApps").map(|dir| dir.join(name))
    }

    fn is_program(path: &Path) -> bool {
        std::fs::symlink_metadata(path).is_ok_and(|metadata| !metadata.is_dir())
    }

    fn first(candidates: impl IntoIterator<Item = Option<PathBuf>>) -> Option<PathBuf> {
        candidates
            .into_iter()
            .flatten()
            .find(|path| is_program(path))
    }

    /// Absolute folders on the PATH. Relative ones depend on the current folder.
    fn path_dirs() -> Vec<PathBuf> {
        std::env::var_os("PATH")
            .map(|path| {
                std::env::split_paths(&path)
                    .filter(|dir| dir.is_absolute())
                    .collect()
            })
            .unwrap_or_default()
    }

    /// Finds a program through its `.cmd` file on the PATH, which is never run itself.
    /// `levels` is how far the program's folder is above the `.cmd` file's folder.
    pub(super) fn beside_script(
        dirs: &[PathBuf],
        script: &str,
        levels: usize,
        program: &str,
    ) -> Option<PathBuf> {
        first(
            dirs.iter()
                .filter(|dir| is_program(&dir.join(script)))
                .map(|dir| dir.ancestors().nth(levels).map(|top| top.join(program))),
        )
    }

    fn find_vscode() -> Option<PathBuf> {
        first([
            in_env_dir("LOCALAPPDATA", r"Programs\Microsoft VS Code\Code.exe"),
            in_env_dir("ProgramFiles", r"Microsoft VS Code\Code.exe"),
            beside_script(&path_dirs(), "code.cmd", 1, "Code.exe"),
        ])
    }

    fn find_cursor() -> Option<PathBuf> {
        first([
            in_env_dir("LOCALAPPDATA", r"Programs\cursor\Cursor.exe"),
            in_env_dir("ProgramFiles", r"cursor\Cursor.exe"),
            // resources\app\bin\cursor.cmd
            beside_script(&path_dirs(), "cursor.cmd", 3, "Cursor.exe"),
        ])
    }

    /// Microsoft's own tool for finding Visual Studio, always installed in this place.
    fn find_visual_studio() -> Option<PathBuf> {
        use std::os::windows::process::CommandExt;
        let vswhere = first([in_env_dir(
            "ProgramFiles(x86)",
            r"Microsoft Visual Studio\Installer\vswhere.exe",
        )])?;
        let output = std::process::Command::new(vswhere)
            .args(["-latest", "-utf8", "-property", "productPath"])
            .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
            .output()
            .ok()?;
        let text = String::from_utf8(output.stdout).ok()?;
        first([text
            .lines()
            .next()
            .map(|line| PathBuf::from(line.trim()))
            .filter(|path| path.is_absolute())])
    }

    /// Installers use folders such as `JetBrains Rider 2026.2` or, for Toolbox, `Rider`.
    fn find_jetbrains(name: &str, program: &str) -> Option<PathBuf> {
        let parents = [
            in_env_dir("ProgramFiles", "JetBrains"),
            in_env_dir("LOCALAPPDATA", "Programs"),
        ];
        let mut found: Vec<PathBuf> = parents
            .into_iter()
            .flatten()
            .filter_map(|parent| std::fs::read_dir(parent).ok())
            .flatten()
            .flatten()
            .filter(|entry| {
                let folder = entry.file_name().to_string_lossy().to_lowercase();
                folder.contains(name)
            })
            .map(|entry| entry.path().join("bin").join(program))
            .filter(|path| is_program(path))
            .collect();
        found.sort(); // the newest version comes last
        found
            .pop()
            .or_else(|| first(path_dirs().iter().map(|dir| Some(dir.join(program)))))
    }

    /// PowerShell 7 if it's installed, otherwise the one that comes with Windows.
    fn find_powershell() -> Option<PathBuf> {
        first([
            in_env_dir("ProgramFiles", r"PowerShell\7\pwsh.exe"),
            app_alias("pwsh.exe"),
            Some(system_root().join(r"System32\WindowsPowerShell\v1.0\powershell.exe")),
        ])
    }
}

#[cfg(not(windows))]
pub const OPEN: &str = "/usr/bin/open";

#[cfg(not(windows))]
pub fn all() -> Vec<Builtin> {
    use AppKind::{Editor, Terminal};
    let app = |id, label, kind, find| Builtin {
        id,
        label,
        kind,
        find,
        style: Style::MacApp,
    };
    // In order of preference: the first one found is the default.
    vec![
        app("vscode", "VS Code", Editor, || {
            find_app("Visual Studio Code.app")
        }),
        app("cursor", "Cursor", Editor, || find_app("Cursor.app")),
        app("rider", "Rider", Editor, || find_app("Rider.app")),
        app("webstorm", "WebStorm", Editor, || find_app("WebStorm.app")),
        app("terminal", "Terminal", Terminal, || {
            find_app("Terminal.app")
        }),
        app("iterm", "iTerm", Terminal, || find_app("iTerm.app")),
        app("warp", "Warp", Terminal, || find_app("Warp.app")),
    ]
}

#[cfg(not(windows))]
fn find_app(name: &str) -> Option<PathBuf> {
    let home = std::env::var_os("HOME")
        .map(|home| PathBuf::from(home).join("Applications"))
        .filter(|dir| dir.is_absolute());
    ["/Applications", "/System/Applications/Utilities"]
        .into_iter()
        .map(PathBuf::from)
        .chain(home)
        .map(|dir| dir.join(name))
        .find(|app| app.is_dir())
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use std::fs;

    /// Legal Windows folder names that a shell or Windows Terminal would misread.
    const NASTY: &[&str] = &[
        r"C:\code\x;calc",
        r"C:\code\x & calc",
        r"C:\code\%PATH%",
        r"C:\code\$(calc)",
        r"C:\code\a, b ^ `c'",
        r"C:\code\-x --new-window",
    ];

    #[test]
    fn terminals_never_get_the_path_as_an_argument() {
        for path in NASTY {
            let dir = Path::new(path);
            for app in all().iter().filter(|app| app.kind == AppKind::Terminal) {
                let plan = app.style.plan(PathBuf::from(r"C:\apps\terminal.exe"), dir);
                assert_eq!(plan.cwd, dir);
                let expected: &[&str] = if app.id == "windows-terminal" {
                    &["-d", "."]
                } else {
                    &[]
                };
                assert_eq!(plan.args, expected, "{} {path}", app.id);
            }
        }
    }

    #[test]
    fn editors_get_the_path_as_one_argument_and_start_in_their_own_folder() {
        for path in NASTY {
            for app in all().iter().filter(|app| app.kind == AppKind::Editor) {
                let program = PathBuf::from(r"C:\apps\editor.exe");
                let plan = app.style.plan(program.clone(), Path::new(path));
                assert_eq!(plan.program, program);
                assert_eq!(plan.args, [*path]);
                assert_eq!(plan.cwd, Path::new(r"C:\apps"));
            }
        }
    }

    #[test]
    fn only_exe_files_are_ever_found() {
        for app in all() {
            if let Some(program) = (app.find)() {
                assert!(program.is_absolute());
                assert_eq!(
                    program.extension().unwrap().to_ascii_lowercase(),
                    "exe",
                    "{}",
                    app.id
                );
            }
        }
    }

    #[test]
    fn uses_the_program_next_to_a_script_never_the_script() {
        let dir = tempfile::tempdir().unwrap();
        let bin = dir.path().join("resources").join("app").join("bin");
        fs::create_dir_all(&bin).unwrap();
        fs::write(bin.join("cursor.cmd"), "").unwrap();
        let dirs = [dir.path().to_path_buf(), bin];
        let find = || super::windows::beside_script(&dirs, "cursor.cmd", 3, "Cursor.exe");

        assert_eq!(find(), None); // the script alone isn't enough
        let program = dir.path().join("Cursor.exe");
        fs::write(&program, "").unwrap();
        assert_eq!(find(), Some(program));
    }
}

#[cfg(all(test, not(windows)))]
mod tests {
    use super::*;

    #[test]
    fn opens_apps_with_the_folder_as_one_argument() {
        let app = PathBuf::from("/Applications/Visual Studio Code.app");
        for path in ["/code/x;calc", "/code/$(calc)", "/code/-R x"] {
            let plan = Style::MacApp.plan(app.clone(), Path::new(path));
            assert_eq!(plan.program, Path::new(OPEN));
            let expected = ["-a", "/Applications/Visual Studio Code.app", path];
            assert_eq!(plan.args, expected);
            assert!(plan.wait);
        }
    }
}
