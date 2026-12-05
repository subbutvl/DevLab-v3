//! Running a trusted project's build or test command (ADR-0015, SPEC-phase-7.md §10). Rust
//! has the commands for each tool; the webview names the tool and build or test, never a
//! program or arguments. Only one runs at a time.
//!
//! Like `scaffold/` and `deps/`, this module names the tools it runs (AGENTS.md rule 3).

use crate::deps::dotnet_target;
use crate::error::{AppError, AppResult, ErrorCode};
use crate::scaffold::run::run_to_end;
use crate::scaffold::tools;
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant};
use tokio::process::Command;
use tokio::sync::Notify;

/// Builds and test runs can take long; Stop ends them earlier.
pub const TIME_LIMIT: Duration = Duration::from_secs(20 * 60);
const MAX_PACKAGE_JSON: u64 = 1024 * 1024;
const CANCEL_POLL: Duration = Duration::from_millis(100);
/// Lines sent to the page while it runs.
const SHOWN_LINES: usize = 2_000;
/// The last lines, which are stored with the result.
pub const KEPT_LINES: usize = 200;

mod redact;
pub use redact::Redactor;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Tool {
    Npm,
    Dotnet,
}

impl Tool {
    pub fn parse(id: &str) -> AppResult<Self> {
        match id {
            "npm" => Ok(Self::Npm),
            "dotnet" => Ok(Self::Dotnet),
            _ => Err(AppError::invalid_input(
                "DevLab can't run commands in this kind of project.",
            )),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Build,
    Test,
}

impl Kind {
    fn name(self) -> &'static str {
        match self {
            Self::Build => "build",
            Self::Test => "test",
        }
    }
}

/// Exactly what runs, for the confirmation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    /// Such as `npm run build`.
    pub command_line: String,
    /// The npm scripts that run, in order: `pre<kind>`, `<kind>` and `post<kind>`, as npm
    /// runs them. Empty for tools without scripts.
    pub scripts: Vec<Script>,
    /// The .NET solution or project that is named, if any.
    pub target: Option<PathBuf>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Script {
    pub name: String,
    pub command: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Outcome {
    Passed,
    Failed,
    Stopped,
    TimedOut,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Finished {
    pub outcome: Outcome,
    /// None if it was stopped, or a signal ended it.
    pub exit_code: Option<i32>,
    pub duration_ms: u64,
    /// The last lines of the output, at most [`KEPT_LINES`], with secrets hidden.
    pub last_lines: Vec<String>,
}

/// The scripts that `npm run <kind>` runs, from the stack's `package.json`, read now. Not
/// through a link. The script itself must be there.
fn npm_scripts(dir: &Path, kind: Kind) -> AppResult<Vec<Script>> {
    let path = dir.join("package.json");
    let metadata = std::fs::symlink_metadata(&path)
        .map_err(|error| AppError::io("Couldn't read package.json.", &error))?;
    if !metadata.is_file() || crate::health::is_link(&metadata) {
        return Err(AppError::invalid_input("package.json isn't a file."));
    }
    let mut text = String::new();
    std::fs::File::open(&path)
        .and_then(|file| file.take(MAX_PACKAGE_JSON).read_to_string(&mut text))
        .map_err(|error| AppError::io("Couldn't read package.json.", &error))?;
    let json: serde_json::Value = serde_json::from_str(text.trim_start_matches('\u{feff}'))
        .map_err(|error| {
            AppError::invalid_input("package.json isn't valid JSON.").with_detail(error.to_string())
        })?;
    let script = |name: &str| {
        json.get("scripts")
            .and_then(|scripts| scripts.get(name))
            .and_then(serde_json::Value::as_str)
            .map(|command| Script {
                name: name.to_string(),
                command: command.to_string(),
            })
    };
    let main = script(kind.name()).ok_or_else(|| {
        AppError::not_found(format!("This project has no {} script.", kind.name()))
    })?;
    Ok(script(&format!("pre{}", kind.name()))
        .into_iter()
        .chain([main])
        .chain(script(&format!("post{}", kind.name())))
        .collect())
}

/// What would run in `dir`. Runs nothing.
pub fn plan(tool: Tool, kind: Kind, dir: &Path) -> AppResult<Plan> {
    match tool {
        Tool::Npm => Ok(Plan {
            command_line: format!("npm run {}", kind.name()),
            scripts: npm_scripts(dir, kind)?,
            target: None,
        }),
        Tool::Dotnet => {
            let target = dotnet_target(dir);
            let name = target
                .as_deref()
                .and_then(Path::file_name)
                .map(|name| format!(" {}", name.to_string_lossy()))
                .unwrap_or_default();
            Ok(Plan {
                command_line: format!("dotnet {}{name}", kind.name()),
                scripts: Vec::new(),
                target,
            })
        }
    }
}

/// The arguments after the program. npm runs through Node.js with npm's own file (ADR-0015
/// §4); `--` would pass more arguments to the script, so there is none.
pub fn arguments(tool: Tool, kind: Kind, plan: &Plan, npm_cli: Option<&Path>) -> Vec<String> {
    match tool {
        Tool::Npm => npm_cli
            .map(|cli| cli.display().to_string())
            .into_iter()
            .chain(["run".to_string(), kind.name().to_string()])
            .collect(),
        Tool::Dotnet => std::iter::once(kind.name().to_string())
            .chain(
                plan.target
                    .iter()
                    .map(|target| target.display().to_string()),
            )
            .collect(),
    }
}

/// The user's own environment, so the build finds its tools as in a terminal, without
/// update notices or first-run steps.
fn command(program: &Path, args: &[String], dir: &Path) -> Command {
    let mut command = Command::new(program);
    command
        .args(args)
        .current_dir(dir)
        .env("npm_config_update_notifier", "false")
        .env("npm_config_fund", "false")
        .env("DOTNET_CLI_TELEMETRY_OPTOUT", "1")
        .env("DOTNET_NOLOGO", "1");
    command
}

/// Only one run at a time, in the whole app.
static RUNNING: AtomicBool = AtomicBool::new(false);

pub struct RunGuard(());

impl RunGuard {
    pub fn take() -> AppResult<Self> {
        if RUNNING
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .is_err()
        {
            return Err(AppError::new(
                ErrorCode::Conflict,
                "Another build or test is running. Stop it or wait for it first.",
            ));
        }
        Ok(Self(()))
    }
}

impl Drop for RunGuard {
    fn drop(&mut self) {
        RUNNING.store(false, Ordering::Release);
    }
}

/// Finds the program, then runs it in `dir`. `forbidden` are the scan roots and the library.
pub async fn start(
    tool: Tool,
    kind: Kind,
    plan: &Plan,
    dir: &Path,
    forbidden: &[PathBuf],
    cancel: &AtomicBool,
    on_line: &(dyn Fn(String) + Send + Sync),
) -> AppResult<Finished> {
    let command = match tool {
        Tool::Npm => {
            let node = tools::node(forbidden).await?;
            let args = arguments(tool, kind, plan, Some(&node.npm_cli));
            command(&node.program, &args, dir)
        }
        Tool::Dotnet => {
            let (program, _) = tools::dotnet(forbidden).await?;
            command(&program, &arguments(tool, kind, plan, None), dir)
        }
    };
    run(command, cancel, TIME_LIMIT, &Redactor::from_env(), on_line).await
}

/// What happens to each line: secrets are hidden, the first lines are shown, and the last
/// ones are kept.
struct Output<'a> {
    redactor: &'a Redactor,
    on_line: &'a (dyn Fn(String) + Send + Sync),
    state: Mutex<(usize, VecDeque<String>)>,
}

impl Output<'_> {
    fn add(&self, line: String) {
        let line = self.redactor.line(&line);
        let mut state = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        let (count, last) = &mut *state;
        *count += 1;
        if *count <= SHOWN_LINES {
            (self.on_line)(line.clone());
        } else if *count == SHOWN_LINES + 1 {
            (self.on_line)(
                "The rest of the output isn't shown here. Its last lines are kept.".to_string(),
            );
        }
        if last.len() == KEPT_LINES {
            last.pop_front();
        }
        last.push_back(line);
    }

    fn last_lines(self) -> Vec<String> {
        let (_, last) = self
            .state
            .into_inner()
            .unwrap_or_else(PoisonError::into_inner);
        last.into()
    }
}

/// Runs the command until it ends, is stopped or takes too long. Only a program that
/// couldn't start is an error; everything else is an outcome to store.
pub async fn run(
    command: Command,
    cancel: &AtomicBool,
    limit: Duration,
    redactor: &Redactor,
    on_line: &(dyn Fn(String) + Send + Sync),
) -> AppResult<Finished> {
    // Never notified: stopping drops the run below, and dropping it stops everything that
    // it started (`Running`).
    let never = Notify::new();
    let started = Instant::now();
    let output = Output {
        redactor,
        on_line,
        state: Mutex::new((0, VecDeque::new())),
    };
    let add = |line: String| output.add(line);
    let stopped = async {
        while !cancel.load(Ordering::Relaxed) {
            tokio::time::sleep(CANCEL_POLL).await;
        }
    };
    let result = tokio::select! {
        result = run_to_end(command, &never, limit, None, &add) => result,
        () = stopped => Err(AppError::new(ErrorCode::Cancelled, "Stopped.")),
    };
    let duration_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
    let (outcome, exit_code) = match result {
        Ok(status) => (
            if status.success() {
                Outcome::Passed
            } else {
                Outcome::Failed
            },
            status.code(),
        ),
        Err(error) if error.code == ErrorCode::Cancelled => (Outcome::Stopped, None),
        Err(error) if error.code == ErrorCode::Timeout => (Outcome::TimedOut, None),
        Err(error) => return Err(error),
    };
    Ok(Finished {
        outcome,
        exit_code,
        duration_ms,
        last_lines: output.last_lines(),
    })
}

#[cfg(test)]
mod tests;
