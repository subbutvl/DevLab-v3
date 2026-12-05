//! Finds the tools that new projects can need (SPEC-phase-4.md §2, ADR-0011). This changes
//! nothing: only two version checks run, and `cargo` never does, because `rustup` can
//! install a toolchain when it's started.

use crate::error::{AppError, AppResult, ErrorCode};
use crate::security::paths::is_within;
use serde::Serialize;
use std::ffi::OsStr;
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;
use tokio::io::AsyncReadExt;
use tokio::process::Command;

const VERSION_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_OUTPUT: u64 = 1024;
const MAX_PACKAGE_JSON: u64 = 256 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Status {
    Found,
    /// It can still be in a folder that DevLab doesn't know.
    NotFound,
    /// Found, but its version couldn't be read.
    Problem,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Tool {
    pub id: &'static str,
    pub label: &'static str,
    /// What new projects need it for.
    pub purpose: &'static str,
    pub status: Status,
    /// None if it isn't known, as for git.
    pub path: Option<PathBuf>,
    pub version: Option<String>,
    pub problem: Option<String>,
}

/// Windows adds `.exe`, and nothing else counts: not `.cmd`, `.bat` or `.ps1`.
fn file_name(name: &str) -> String {
    format!("{name}{}", std::env::consts::EXE_SUFFIX)
}

/// Absolute folders on the PATH, then the usual ones. On macOS, apps that aren't started
/// from a terminal have a shorter PATH.
fn search_dirs(path: Option<&OsStr>, usual: &[PathBuf]) -> Vec<PathBuf> {
    let on_path = path.map(|path| std::env::split_paths(path).collect::<Vec<_>>());
    on_path
        .unwrap_or_default()
        .into_iter()
        .chain(usual.iter().cloned())
        .filter(|dir| dir.is_absolute())
        .collect()
}

fn usual_dirs() -> Vec<PathBuf> {
    let env_dir = |name: &str, rest: &str| std::env::var_os(name).map(|v| Path::new(&v).join(rest));
    #[cfg(windows)]
    let dirs = vec![
        env_dir("ProgramFiles", "nodejs"),
        env_dir("ProgramFiles", "dotnet"),
        env_dir("USERPROFILE", r".cargo\bin"),
    ];
    #[cfg(not(windows))]
    let dirs = vec![
        Some(PathBuf::from("/opt/homebrew/bin")),
        Some(PathBuf::from("/usr/local/bin")),
        Some(PathBuf::from("/usr/local/share/dotnet")),
        env_dir("HOME", ".dotnet"),
        env_dir("HOME", ".cargo/bin"),
    ];
    dirs.into_iter().flatten().collect()
}

/// A program as it was found, and where it really is.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Program {
    found: PathBuf,
    real: PathBuf,
}

/// The first real program with this name. `forbidden` are the scan roots and the library:
/// anything that changes a project could replace a program there.
fn find(name: &str, dirs: &[PathBuf], forbidden: &[PathBuf]) -> Option<Program> {
    dirs.iter().find_map(|dir| {
        let found = dir.join(file_name(name));
        let real = allowed(&found, forbidden)?;
        is_program(&real).then_some(Program { found, real })
    })
}

/// The real path, if neither it nor the folder that it's found in is in `forbidden`.
fn allowed(path: &Path, forbidden: &[PathBuf]) -> Option<PathBuf> {
    let real = dunce::canonicalize(path).ok()?;
    let parent = dunce::canonicalize(path.parent()?).ok()?;
    let is_forbidden = |path: &Path| forbidden.iter().any(|dir| is_within(path, dir));
    (!is_forbidden(&real) && !is_forbidden(&parent)).then_some(real)
}

#[cfg(windows)]
fn is_program(path: &Path) -> bool {
    let is_exe = path
        .extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("exe"));
    is_exe && path.is_file()
}

/// Some version managers use a script with the program's name.
#[cfg(not(windows))]
fn is_program(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    let executable = std::fs::metadata(path)
        .is_ok_and(|metadata| metadata.is_file() && metadata.permissions().mode() & 0o111 != 0);
    let mut start = [0; 2];
    let read = File::open(path).and_then(|mut file| file.read_exact(&mut start));
    executable && read.is_ok() && &start != b"#!"
}

/// Variables that can load other code, also for a version check.
fn is_unsafe_variable(name: &str) -> bool {
    let name = name.to_uppercase();
    [
        "NODE_", "NPM_", "DOTNET_", "COMPLUS_", "CORECLR_", "MSBUILD", "NUGET_",
    ]
    .iter()
    .any(|prefix| name.starts_with(prefix))
}

/// Without variables that can load other code, and without first-run steps, such as a
/// certificate for HTTPS, or telemetry.
pub(crate) fn clean_command(program: &Path) -> Command {
    let mut command = Command::new(program);
    for (name, _) in std::env::vars_os() {
        if is_unsafe_variable(&name.to_string_lossy()) {
            command.env_remove(&name);
        }
    }
    command
        .env("DOTNET_CLI_TELEMETRY_OPTOUT", "1")
        .env("DOTNET_NOLOGO", "1")
        .env("DOTNET_SKIP_FIRST_TIME_EXPERIENCE", "1")
        .env("DOTNET_GENERATE_ASPNET_CERTIFICATE", "false")
        .env("DOTNET_ADD_GLOBAL_TOOLS_TO_PATH", "false")
        .env("DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE", "1");
    command
}

/// Runs in the program's own folder, so no settings from a project apply.
fn version_command(program: &Path) -> Command {
    let mut command = clean_command(program);
    command
        .arg("--version")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    if let Some(dir) = program.parent() {
        command.current_dir(dir);
    }
    #[cfg(windows)]
    command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    command
}

/// Runs `dotnet` in `dir`. Its own settings and caches are in `home`, not in the user's.
pub fn dotnet_command(program: &Path, args: &[String], dir: &Path, home: &Path) -> Command {
    let mut command = clean_command(program);
    command
        .args(args)
        .env("DOTNET_CLI_HOME", home)
        .current_dir(dir);
    command
}

/// Only the system's own programs: the npm tools don't need others, such as git.
fn system_path() -> std::ffi::OsString {
    if cfg!(windows) {
        let windows = std::env::var_os("SystemRoot").unwrap_or_else(|| r"C:\Windows".into());
        Path::new(&windows).join("System32").into_os_string()
    } else {
        "/usr/bin:/bin".into()
    }
}

/// Runs npm in `dir`, to install a tool. The user's own npm settings apply.
pub fn npm_command(node: &Path, args: &[String], dir: &Path) -> Command {
    let mut command = clean_command(node);
    command
        .args(args)
        .env("PATH", system_path())
        .current_dir(dir);
    command
}

/// Runs a tool from npm in `dir`. It gets its own home folder, and none of the user's
/// variables, which can contain secrets. It still runs with the user's rights.
pub fn npm_tool_command(node: &Path, args: &[String], dir: &Path, home: &Path) -> Command {
    let mut command = Command::new(node);
    command.args(args).env_clear().current_dir(dir);
    for name in ["SystemRoot", "ComSpec"] {
        if let Some(value) = std::env::var_os(name).filter(|_| cfg!(windows)) {
            command.env(name, value);
        }
    }
    for name in [
        "HOME",
        "USERPROFILE",
        "APPDATA",
        "LOCALAPPDATA",
        "XDG_CONFIG_HOME",
        "XDG_CACHE_HOME",
        "TEMP",
        "TMP",
        "TMPDIR",
    ] {
        command.env(name, home);
    }
    command
        .env("PATH", system_path())
        .env("CI", "1")
        .env("NO_COLOR", "1")
        .env("NO_UPDATE_NOTIFIER", "1")
        .env("NEXT_TELEMETRY_DISABLED", "1")
        .env("NG_CLI_ANALYTICS", "false");
    command
}

/// "v26.7.0" becomes "26.7.0". Anything else that a program prints is ignored.
fn parse_version(text: &str) -> Option<String> {
    let version = text.lines().next()?.trim();
    let version = version.strip_prefix('v').unwrap_or(version);
    let valid = version.len() <= 40
        && version.starts_with(|c: char| c.is_ascii_digit())
        && version.split('.').count() >= 3
        && version
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '+'));
    valid.then(|| version.to_string())
}

/// None if it fails, takes too long, or prints something else.
async fn read_version(mut command: Command, limit: Duration) -> Option<String> {
    let run = async {
        let mut child = command.spawn().ok()?;
        let mut text = Vec::new();
        let stdout = child.stdout.take()?;
        stdout.take(MAX_OUTPUT).read_to_end(&mut text).await.ok()?;
        let status = child.wait().await.ok()?;
        status.success().then_some(text)
    };
    // Dropping it stops the program.
    let text = tokio::time::timeout(limit, run).await.ok()??;
    parse_version(&String::from_utf8_lossy(&text))
}

/// Its own file, which `node` can run without a script.
fn npm_cli(npm: &Path) -> PathBuf {
    npm.join("bin").join("npm-cli.js")
}

/// The npm that belongs to this Node.js: its folder and version. Nothing runs.
fn find_npm(node: &Program, forbidden: &[PathBuf]) -> Option<(PathBuf, Option<String>)> {
    let places: &[&str] = if cfg!(windows) {
        &["node_modules/npm"]
    } else {
        &["../lib/node_modules/npm", "../libexec/lib/node_modules/npm"]
    };
    let dirs = [&node.found, &node.real];
    dirs.iter()
        .filter_map(|program| program.parent())
        .flat_map(|dir| places.iter().map(move |place| dir.join(place)))
        .find_map(|dir| {
            let dir = allowed(&dir, forbidden)?;
            let script = allowed(&npm_cli(&dir), forbidden)?;
            let package = allowed(&dir.join("package.json"), forbidden)?;
            let inside = is_within(&script, &dir) && is_within(&package, &dir);
            (inside && script.is_file()).then(|| (dir, package_version(&package)))
        })
}

fn package_version(path: &Path) -> Option<String> {
    let mut text = String::new();
    let file = File::open(path).ok()?;
    file.take(MAX_PACKAGE_JSON).read_to_string(&mut text).ok()?;
    let json: serde_json::Value = serde_json::from_str(&text).ok()?;
    parse_version(json.get("version")?.as_str()?)
}

const NO_VERSION: &str = "Its version couldn't be read, so DevLab can't use it.";
const NO_SDK: &str = "Its version couldn't be read. It may only have a runtime, not an SDK.";

/// The state of a tool whose version has to be known.
fn with_version(
    (id, label, purpose): (&'static str, &'static str, &'static str),
    found: Option<(PathBuf, Option<String>)>,
    problem: &str,
) -> Tool {
    let (status, path, version) = match found {
        Some((path, Some(version))) => (Status::Found, Some(path), Some(version)),
        Some((path, None)) => (Status::Problem, Some(path), None),
        None => (Status::NotFound, None, None),
    };
    Tool {
        id,
        label,
        purpose,
        status,
        path,
        version,
        problem: (status == Status::Problem).then(|| problem.to_string()),
    }
}

/// The .NET SDK and its version. `forbidden` must be canonical.
pub async fn dotnet(forbidden: &[PathBuf]) -> AppResult<(PathBuf, String)> {
    let dirs = search_dirs(std::env::var_os("PATH").as_deref(), &usual_dirs());
    let Some(program) = find("dotnet", &dirs, forbidden) else {
        return Err(AppError::not_found(
            "The .NET SDK wasn't found. See Settings → New projects.",
        ));
    };
    match read_version(version_command(&program.real), VERSION_TIMEOUT).await {
        Some(version) => Ok((program.real, version)),
        None => Err(AppError::new(
            ErrorCode::LaunchFailed,
            "The .NET SDK can't be used. See Settings → New projects.",
        )),
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Node {
    pub program: PathBuf,
    pub version: String,
    /// npm's own file, which Node.js runs.
    pub npm_cli: PathBuf,
}

/// Node.js and the npm that belongs to it. `forbidden` must be canonical.
pub async fn node(forbidden: &[PathBuf]) -> AppResult<Node> {
    let dirs = search_dirs(std::env::var_os("PATH").as_deref(), &usual_dirs());
    let Some(program) = find("node", &dirs, forbidden) else {
        return Err(AppError::not_found(
            "Node.js wasn't found. See Settings → New projects.",
        ));
    };
    let Some((npm, Some(_))) = find_npm(&program, forbidden) else {
        return Err(AppError::not_found(
            "The npm of this Node.js wasn't found, or can't be used. See Settings → New projects.",
        )
        .with_detail(program.found.display().to_string()));
    };
    match read_version(version_command(&program.real), VERSION_TIMEOUT).await {
        Some(version) => Ok(Node {
            program: program.real,
            version,
            npm_cli: npm_cli(&npm),
        }),
        None => Err(AppError::new(
            ErrorCode::LaunchFailed,
            "Node.js can't be used. See Settings → New projects.",
        )),
    }
}

/// Finds every tool. `forbidden` must be canonical.
pub async fn list(forbidden: &[PathBuf]) -> Vec<Tool> {
    let dirs = search_dirs(std::env::var_os("PATH").as_deref(), &usual_dirs());
    list_in(&dirs, forbidden).await
}

async fn list_in(dirs: &[PathBuf], forbidden: &[PathBuf]) -> Vec<Tool> {
    let node = find("node", dirs, forbidden);
    let dotnet = find("dotnet", dirs, forbidden);
    let cargo = find("cargo", dirs, forbidden);
    let npm = node.as_ref().and_then(|node| find_npm(node, forbidden));
    let version_of = |program: Option<Program>| async {
        let real = program?.real;
        let version = read_version(version_command(&real), VERSION_TIMEOUT).await;
        Some((real, version))
    };
    let (node, dotnet, git) =
        tokio::join!(version_of(node), version_of(dotnet), crate::git::version());

    vec![
        with_version(
            (
                "node",
                "Node.js",
                "JavaScript, TypeScript and Tauri projects",
            ),
            node,
            NO_VERSION,
        ),
        with_version(
            (
                "npm",
                "npm",
                "Downloading the tools that create those projects",
            ),
            npm,
            NO_VERSION,
        ),
        with_version(("dotnet", ".NET SDK", ".NET projects"), dotnet, NO_SDK),
        Tool {
            id: "cargo",
            label: "Rust (Cargo)",
            purpose: "Building Tauri projects. It isn't needed to create them",
            status: if cargo.is_some() {
                Status::Found
            } else {
                Status::NotFound
            },
            path: cargo.map(|program| program.found),
            version: None,
            problem: None,
        },
        Tool {
            id: "git",
            label: "Git",
            purpose: "The new project's repository",
            status: if git.is_some() {
                Status::Found
            } else {
                Status::NotFound
            },
            path: None,
            version: git,
            problem: None,
        },
    ]
}

#[cfg(test)]
#[path = "tools_tests.rs"]
mod tests;
