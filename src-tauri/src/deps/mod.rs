//! Checking a project's packages against a package registry (ADR-0014, SPEC-phase-7.md §9).
//! Rust has the commands, one pair per tool, with fixed arguments; the webview only names the
//! tool. Nothing installs, updates or fixes packages. The stack provider in TypeScript reads
//! what the tool wrote.
//!
//! Like `scaffold/`, this module names the tools it runs (AGENTS.md rule 3).

use crate::error::{AppError, AppResult, ErrorCode};
use crate::running::{Running, Stop};
use crate::scaffold::run::clean_line;
use crate::scaffold::tools;
use crate::security::paths::is_within;
use serde::Serialize;
use std::path::{Component, Path, PathBuf};
use std::pin::pin;
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tokio::io::{AsyncRead, AsyncReadExt};
use tokio::process::Command;

/// For each command.
pub const TIME_LIMIT: Duration = Duration::from_secs(120);
/// More is refused: the provider couldn't read it anyway.
pub const MAX_STDOUT: usize = 16 * 1024 * 1024;
/// The start of what the tool says on stderr is kept; the rest is read and dropped.
const MAX_STDERR: usize = 64 * 1024;
const MAX_STDERR_LINES: usize = 40;
/// What a tool left running can keep its output open.
const OUTPUT_GRACE: Duration = Duration::from_secs(2);
const CANCEL_POLL: Duration = Duration::from_millis(100);

const NPM_OUTDATED: &[&str] = &["outdated", "--json", "--long"];
const NPM_AUDIT: &[&str] = &["audit", "--json"];
/// `--no-restore`: .NET only reads the project and its last restore. Restoring would run
/// MSBuild targets and could write files.
const DOTNET_OUTDATED: &[&str] = &[
    "list",
    "package",
    "--outdated",
    "--format",
    "json",
    "--no-restore",
];
const DOTNET_VULNERABLE: &[&str] = &[
    "list",
    "package",
    "--vulnerable",
    "--include-transitive",
    "--format",
    "json",
    "--no-restore",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Tool {
    Npm,
    Dotnet,
}

impl Tool {
    /// The id the webview sends. Anything else is refused.
    pub fn parse(id: &str) -> AppResult<Self> {
        match id {
            "npm" => Ok(Self::Npm),
            "dotnet" => Ok(Self::Dotnet),
            _ => Err(AppError::invalid_input(
                "DevLab can't check this kind of project.",
            )),
        }
    }

    /// The arguments for outdated packages, then for vulnerable ones.
    pub fn commands(self) -> [&'static [&'static str]; 2] {
        match self {
            Self::Npm => [NPM_OUTDATED, NPM_AUDIT],
            Self::Dotnet => [DOTNET_OUTDATED, DOTNET_VULNERABLE],
        }
    }
}

/// The stack's folder: `root` is relative to the project, with `/`, and "" is the project
/// itself. It must be a real folder inside the project (SPEC-phase-7.md §1.1).
pub fn stack_dir(project: &Path, root: &str) -> AppResult<PathBuf> {
    let refused = || {
        AppError::not_allowed("This folder isn't inside the project.").with_detail(root.to_string())
    };
    let relative = Path::new(root);
    let plain = relative
        .components()
        .all(|component| matches!(component, Component::Normal(_)));
    if !plain {
        return Err(refused());
    }
    let dir = dunce::canonicalize(project.join(relative)).map_err(|error| {
        AppError::io("Couldn't open the stack's folder.", &error).with_detail(root.to_string())
    })?;
    if !is_within(&dir, project) {
        return Err(refused());
    }
    if !dir.is_dir() {
        return Err(
            AppError::invalid_input("This path is not a folder.").with_detail(root.to_string())
        );
    }
    Ok(dir)
}

/// What one command wrote, and how it ended. A tool's own failure, such as a missing
/// lockfile, isn't an error here: the provider reads its message.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Output {
    /// None if a signal ended it.
    pub exit_code: Option<i32>,
    pub stdout: String,
    /// Plain text, shortened.
    pub stderr: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Checked {
    pub outdated: Output,
    pub vulnerable: Output,
}

/// Runs both commands of `tool` in `dir`. `forbidden` are the scan roots and the library: a
/// program there is never used.
pub async fn check(
    tool: Tool,
    dir: &Path,
    forbidden: &[PathBuf],
    cancel: &AtomicBool,
) -> AppResult<Checked> {
    let [first, second] = tool.commands();
    let [outdated, vulnerable] = match tool {
        Tool::Npm => {
            let node = tools::node(forbidden).await?;
            [
                npm_command(&node, first, dir),
                npm_command(&node, second, dir),
            ]
        }
        Tool::Dotnet => {
            let (program, _) = tools::dotnet(forbidden).await?;
            let target = dotnet_target(dir);
            [
                dotnet_command(&program, first, dir, target.as_deref()),
                dotnet_command(&program, second, dir, target.as_deref()),
            ]
        }
    };
    let outdated = run(outdated, cancel, TIME_LIMIT).await?;
    let vulnerable = run(vulnerable, cancel, TIME_LIMIT).await?;
    Ok(Checked {
        outdated,
        vulnerable,
    })
}

/// npm through Node.js with its own file (ADR-0011): no scripts, no update notice, no
/// colors, and only the system's programs on its PATH. The project's and the user's npm
/// settings still apply (ADR-0014 §5).
fn npm_command(node: &tools::Node, args: &[&str], dir: &Path) -> Command {
    let args: Vec<String> = std::iter::once(node.npm_cli.display().to_string())
        .chain(args.iter().map(|arg| (*arg).to_string()))
        .collect();
    let mut command = tools::npm_command(&node.program, &args, dir);
    command
        .env("npm_config_ignore_scripts", "true")
        .env("npm_config_update_notifier", "false")
        .env("npm_config_fund", "false")
        .env("npm_config_color", "false")
        .env("NO_COLOR", "1");
    command
}

/// The file that `dotnet list` should use in `dir`: its only solution, or else its only
/// project. Without one, .NET looks itself and fails if it finds more than one, and that
/// message is shown. Links are never chosen.
pub(crate) fn dotnet_target(dir: &Path) -> Option<PathBuf> {
    let mut solutions = Vec::new();
    let mut projects = Vec::new();
    for entry in std::fs::read_dir(dir).ok()?.flatten() {
        let Ok(metadata) = std::fs::symlink_metadata(entry.path()) else {
            continue;
        };
        if !metadata.is_file() || crate::health::is_link(&metadata) {
            continue;
        }
        let path = entry.path();
        let extension = path
            .extension()
            .map(|e| e.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        match extension.as_str() {
            "sln" | "slnx" => solutions.push(path),
            "csproj" | "fsproj" | "vbproj" => projects.push(path),
            _ => {}
        }
    }
    match (solutions.len(), projects.len()) {
        (1, _) => solutions.pop(),
        (0, 1) => projects.pop(),
        _ => None,
    }
}

/// The user's NuGet settings apply, so the user's home stays as it is. `target` comes right
/// after `list`.
fn dotnet_command(program: &Path, args: &[&str], dir: &Path, target: Option<&Path>) -> Command {
    let mut command = tools::clean_command(program);
    match (args.split_first(), target) {
        (Some((list, rest)), Some(target)) => {
            command.arg(list).arg(target).args(rest);
        }
        _ => {
            command.args(args);
        }
    }
    command.current_dir(dir);
    command
}

/// Reads up to `cap` bytes and drops the rest, so the tool never waits. True if there was
/// more.
async fn read_capped(mut source: impl AsyncRead + Unpin, cap: usize) -> (Vec<u8>, bool) {
    let mut kept = Vec::new();
    let mut over = false;
    let mut buffer = vec![0; 16 * 1024];
    while let Ok(count @ 1..) = source.read(&mut buffer).await {
        let room = cap.saturating_sub(kept.len());
        if count > room {
            over = true;
        }
        kept.extend_from_slice(&buffer[..count.min(room)]);
    }
    (kept, over)
}

/// Plain text: the first lines, without colors or control characters.
fn clean_stderr(bytes: &[u8]) -> String {
    bytes
        .split(|byte| matches!(byte, b'\n' | b'\r'))
        .map(clean_line)
        .filter(|line| !line.trim().is_empty())
        .take(MAX_STDERR_LINES)
        .collect::<Vec<_>>()
        .join("\n")
}

/// Runs the command without input until it ends, is cancelled or takes too long. Then
/// everything that it started is stopped.
pub async fn run(mut command: Command, cancel: &AtomicBool, limit: Duration) -> AppResult<Output> {
    if cancel.load(Ordering::Relaxed) {
        return Err(cancelled());
    }
    command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    let failed = |message: &str| AppError::new(ErrorCode::LaunchFailed, message);
    let mut tool = Running::start(command, Stop::Everything)
        .map_err(|error| failed("Couldn't start the tool.").with_detail(error.to_string()))?;
    let (Some(stdout), Some(stderr)) = (tool.stdout(), tool.stderr()) else {
        return Err(failed("Couldn't read the tool's output."));
    };
    let mut read = pin!(async {
        tokio::join!(
            read_capped(stdout, MAX_STDOUT),
            read_capped(stderr, MAX_STDERR)
        )
    });
    let mut time_out = pin!(tokio::time::sleep(limit));
    let mut poll = tokio::time::interval(CANCEL_POLL);
    let mut output = None;
    // Returning early drops `tool`, which stops everything that it started.
    let status = loop {
        tokio::select! {
            status = tool.wait() => break status.map_err(|error| {
                failed("Couldn't wait for the tool.").with_detail(error.to_string())
            })?,
            done = &mut read, if output.is_none() => output = Some(done),
            _ = poll.tick() => if cancel.load(Ordering::Relaxed) {
                return Err(cancelled());
            },
            () = &mut time_out => {
                return Err(AppError::new(
                    ErrorCode::Timeout,
                    "The tool took too long, so DevLab stopped it.",
                ));
            }
        }
    };
    tool.stop();
    let ((stdout, too_much), (stderr, _)) = match output {
        Some(done) => done,
        None => tokio::time::timeout(OUTPUT_GRACE, read)
            .await
            .map_err(|_| failed("The tool's output didn't end."))?,
    };
    if too_much {
        return Err(failed("The tool wrote too much to read.")
            .with_detail(format!("More than {} MB.", MAX_STDOUT / 1024 / 1024)));
    }
    Ok(Output {
        exit_code: status.code(),
        stdout: String::from_utf8_lossy(&stdout).into_owned(),
        stderr: clean_stderr(&stderr),
    })
}

fn cancelled() -> AppError {
    AppError::new(ErrorCode::Cancelled, "Cancelled.")
}

#[cfg(test)]
mod tests;
