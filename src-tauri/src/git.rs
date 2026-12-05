//! Runs the system `git` (ADR-0003). Everything here only reads, except
//! `write` and `sync`, which have their own rules (ADR-0008).
//!
//! DevLab runs git on its own in every project, including ones the user only downloaded.
//! A repository's config can make even read-only git commands run programs, so every call:
//! - ignores inherited `GIT_*` variables, and blocks prompts, locks, fetches and protocols;
//! - turns off `core.fsmonitor`, hooks, signature checks and, for `status`, the filters
//!   that the repository itself configures;
//! - doesn't look into submodules, whose own config would apply.
//!
//! Overrides are passed as `GIT_CONFIG_KEY_n` / `GIT_CONFIG_VALUE_n`. With `-c key=value`,
//! git splits at the first `=`, so a filter named `a=b` would escape its override.

pub mod changes;
pub mod history;
pub mod process;
pub mod refs;
pub mod remote;
pub mod sync;
pub mod write;

use crate::error::{AppError, AppResult, ErrorCode};
use process::Stop;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;
use tokio::process::Command;

/// For everything DevLab asks git about one project (SPEC-phase-1.md §8).
pub const SUMMARY_TIMEOUT: Duration = Duration::from_secs(5);
const VERSION_TIMEOUT: Duration = Duration::from_secs(5);
/// Something the user is waiting for, like the list of changes.
const READ_TIMEOUT: Duration = Duration::from_secs(30);
const MAX_STDOUT: u64 = 8 * 1024 * 1024;
const MAX_ERROR_CHARS: usize = 400;
/// The output of a hook.
const MAX_DETAIL_CHARS: usize = 8_000;

/// These say where the user's own git setup is. Every other `GIT_*` variable is dropped:
/// `GIT_DIR`, for example, would point each call at the wrong repository.
const KEPT_ENV: &[&str] = &[
    "GIT_CONFIG_GLOBAL",
    "GIT_CONFIG_SYSTEM",
    "GIT_CONFIG_NOSYSTEM",
    "GIT_EXEC_PATH",
];

const SAFE_CONFIG: &[(&str, &str)] = &[
    ("core.fsmonitor", "false"),
    ("core.hooksPath", "/dev/null"),
    ("log.showSignature", "false"),
    // Don't treat the project folder itself as a bare repository.
    ("safe.bareRepository", "explicit"),
];

#[derive(Debug, Default, PartialEq, Eq)]
pub struct Status {
    /// None when HEAD is detached.
    pub branch: Option<String>,
    pub detached: bool,
    pub has_commits: bool,
    pub ahead: u32,
    pub behind: u32,
    /// Tracked files with changes, including conflicts.
    pub dirty: u32,
    pub untracked: u32,
    pub stashes: u32,
    /// Changed and untracked paths, relative to the repository; folders end with `/`.
    pub changed_paths: Vec<String>,
}

#[derive(Debug, PartialEq, Eq)]
pub struct Commit {
    pub time_ms: u64,
    pub subject: String,
}

#[derive(Debug)]
pub struct RepoInfo {
    pub status: Status,
    pub last_commit: Option<Commit>,
    /// The `origin` URL without credentials.
    pub remote_url: Option<String>,
    /// Commits on a local branch or HEAD that no remote-tracking branch has, up to
    /// `MAX_UNPUSHED`. None if git couldn't count them.
    pub unpushed: Option<u32>,
}

/// Counting stops here; more is shown as "1000 or more".
pub const MAX_UNPUSHED: u32 = 1000;

struct Output {
    /// None if git was stopped by a signal.
    code: Option<i32>,
    stdout: Vec<u8>,
    stderr: String,
    /// There was more on stdout.
    truncated: bool,
}

impl Output {
    fn ok(self) -> AppResult<Vec<u8>> {
        if self.code == Some(0) {
            return Ok(self.stdout);
        }
        Err(failed("Git couldn't read this repository.").with_detail(clean_message(&self.stderr)))
    }
}

fn failed(message: &str) -> AppError {
    AppError::new(ErrorCode::GitFailed, message)
}

/// Apps started from the macOS Finder don't get the shell's PATH, so look in the usual
/// places for a newer git before using the system one.
fn program() -> &'static str {
    #[cfg(target_os = "macos")]
    for path in ["/opt/homebrew/bin/git", "/usr/local/bin/git"] {
        if Path::new(path).is_file() {
            return path;
        }
    }
    "git"
}

/// For reading: nothing from the repository may run.
fn command(args: &[&str], config: &[(String, String)]) -> Command {
    let all_config = SAFE_CONFIG
        .iter()
        .copied()
        .chain(config.iter().map(|(k, v)| (k.as_str(), v.as_str())));
    let mut command = base_command(args, all_config);
    command
        .env("GIT_OPTIONAL_LOCKS", "0")
        // Partial clones fetch missing objects on demand. Older versions of git don't know
        // the first variable; the second allows only a protocol that doesn't exist.
        .env("GIT_NO_LAZY_FETCH", "1")
        .env("GIT_ALLOW_PROTOCOL", "none")
        .env("LC_ALL", "C");
    command
}

/// What reads and writes have in common: no inherited `GIT_*` settings, and no prompts.
fn base_command<'a>(args: &[&str], config: impl Iterator<Item = (&'a str, &'a str)>) -> Command {
    let mut command = Command::new(program());
    for (name, _) in std::env::vars_os() {
        let upper = name.to_string_lossy().to_uppercase();
        if upper.starts_with("GIT_") && !KEPT_ENV.contains(&upper.as_str()) {
            command.env_remove(&name);
        }
    }

    let mut count = 0;
    for (key, value) in config {
        command.env(format!("GIT_CONFIG_KEY_{count}"), key);
        command.env(format!("GIT_CONFIG_VALUE_{count}"), value);
        count += 1;
    }

    command
        .env("GIT_CONFIG_COUNT", count.to_string())
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GCM_INTERACTIVE", "never")
        .arg("--no-pager")
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        // `process` can also stop what git started.
        .kill_on_drop(true);
    command
}

async fn run(command: Command) -> AppResult<Output> {
    run_with_input(command, None).await
}

async fn run_with_input(command: Command, input: Option<&[u8]>) -> AppResult<Output> {
    let output = run_limited(command, input, MAX_STDOUT).await?;
    if output.truncated {
        return Err(failed("This repository has too many changes to list."));
    }
    Ok(output)
}

/// For reads. Keeps up to `max_stdout` bytes and says if there was more.
async fn run_limited(command: Command, input: Option<&[u8]>, max_stdout: u64) -> AppResult<Output> {
    process::run(command, Stop::OnlyProgram, input, max_stdout, &mut |_| {}).await
}

/// Runs git in `repo`, which must be canonical and allowed.
async fn run_in(repo: &Path, args: &[&str], config: &[(String, String)]) -> AppResult<Output> {
    run(command_in(repo, args, config)).await
}

fn command_in(repo: &Path, args: &[&str], config: &[(String, String)]) -> Command {
    let mut command = command(&[], config);
    set_repo(&mut command, repo, args);
    command
}

/// Adds the repository and what to do in it.
fn set_repo(command: &mut Command, repo: &Path, args: &[&str]) {
    command.arg("-C").arg(repo).args(args);
    // Never look for a repository above the project folder.
    if let Some(parent) = repo.parent() {
        command.env("GIT_CEILING_DIRECTORIES", parent);
    }
}

async fn with_timeout<T>(
    limit: Duration,
    work: impl std::future::Future<Output = AppResult<T>>,
) -> AppResult<T> {
    tokio::time::timeout(limit, work)
        .await
        .unwrap_or_else(|_| Err(AppError::new(ErrorCode::Timeout, "Git took too long.")))
}

/// "2.56.1", or None if git isn't installed or doesn't work.
pub async fn version() -> Option<String> {
    let output = with_timeout(VERSION_TIMEOUT, run(command(&["--version"], &[])))
        .await
        .ok()?;
    let text = String::from_utf8(output.ok().ok()?).ok()?;
    let version = text.trim().strip_prefix("git version ")?;
    Some(version.to_string())
}

/// Reads the repository at `repo`, which must be canonical, allowed and contain `.git`.
pub async fn repo_info(repo: &Path, limit: Duration) -> AppResult<RepoInfo> {
    with_timeout(limit, async {
        // Neither of these reads files in the working folder, so no filter can run.
        let (top, filters) = tokio::try_join!(
            run_in(repo, &["rev-parse", "--show-toplevel"], &[]),
            filter_overrides(repo),
        )?;
        ensure_top_level(repo, &top.ok()?)?;

        let status_args = [
            "status",
            "--porcelain=v2",
            "--branch",
            "--ahead-behind",
            "--show-stash",
            "--untracked-files=normal",
            // "dirty" would run `git status` inside each submodule, with its own config.
            "--ignore-submodules=dirty",
            "-z",
        ];
        let log_args = [
            "log",
            "-1",
            "--no-show-signature",
            "--no-color",
            "--encoding=UTF-8",
            "--format=%ct%x1f%s",
        ];
        let max = format!("--max-count={MAX_UNPUSHED}");
        // Only commits that exist nowhere else: on no remote-tracking branch, as far as this
        // repository knows from its last fetch.
        let unpushed_args = [
            "rev-list",
            "--count",
            max.as_str(),
            "HEAD",
            "--branches",
            "--not",
            "--remotes",
        ];
        let (status, log, remote, unpushed) = tokio::try_join!(
            run_in(repo, &status_args, &filters),
            run_in(repo, &log_args, &[]),
            run_in(repo, &["remote", "get-url", "origin"], &[]),
            run_in(repo, &unpushed_args, &[]),
        )?;

        let status = parse_status(&status.ok()?);
        // `git log` fails when there are no commits yet.
        let last_commit = if status.has_commits {
            Some(parse_commit(&log.ok()?)?)
        } else {
            None
        };
        // `HEAD` doesn't resolve when there are no commits yet.
        let unpushed = if status.has_commits {
            unpushed
                .ok()
                .ok()
                .and_then(|count| String::from_utf8_lossy(&count).trim().parse().ok())
        } else {
            Some(0)
        };
        Ok(RepoInfo {
            status,
            last_commit,
            unpushed,
            // Fails when there is no remote called "origin".
            remote_url: remote
                .ok()
                .ok()
                .map(|url| strip_credentials(String::from_utf8_lossy(&url).trim()))
                .filter(|url| !url.is_empty()),
        })
    })
    .await
}

/// Whether `dir` is a repository, or in one. Only a `.git` that is clearly missing doesn't
/// count. `dir` must be canonical.
pub fn in_repository(dir: &Path) -> bool {
    dir.ancestors().any(|folder| {
        !std::fs::symlink_metadata(folder.join(".git"))
            .is_err_and(|error| error.kind() == std::io::ErrorKind::NotFound)
    })
}

/// Turns a project into a repository (SPEC-phase-4.md §6). `dir` must be canonical and in
/// one of the `roots`. No scan root can become one: it would include other projects.
/// Nothing in the project runs, and no file of it is read or changed.
pub async fn init_project(dir: &Path, roots: &[PathBuf]) -> AppResult<()> {
    let contains_root = roots
        .iter()
        .any(|root| crate::security::paths::is_within(root, dir));
    if contains_root {
        return Err(AppError::invalid_input(
            "A scan root can't become a repository, because it can have other projects.",
        ));
    }
    if in_repository(dir) {
        return Err(AppError::new(
            ErrorCode::Conflict,
            "This folder is already a git repository, or is in one.",
        ));
    }
    init(dir).await
}

/// Turns `dir`, which can't be in a repository, into one. Without templates, because they
/// can add hooks, which are programs.
pub async fn init(dir: &Path) -> AppResult<()> {
    let args = ["init", "--quiet", "--template=", "--initial-branch=main"];
    let mut command = base_command(&[], SAFE_CONFIG.iter().copied());
    set_repo(&mut command, dir, &args);
    let mut ignore = |_| {};
    let run = process::run(command, Stop::Everything, None, MAX_STDOUT, &mut ignore);
    let output = with_timeout(READ_TIMEOUT, run).await?;
    if output.code == Some(0) {
        return Ok(());
    }
    Err(failed("Git couldn't set up the folder.").with_detail(clean_message(&output.stderr)))
}

/// Which of these `/`-separated paths git ignores. Tracked files never count as ignored.
pub async fn ignored(repo: &Path, paths: &[String], limit: Duration) -> AppResult<HashSet<String>> {
    with_timeout(limit, async {
        let top = run_in(repo, &["rev-parse", "--show-toplevel"], &[]).await?;
        ensure_top_level(repo, &top.ok()?)?;
        // Sent through stdin, so no name can act as an option. A name that starts with `:`
        // would be special, so each one gets `./` in front (this command doesn't support
        // --literal-pathspecs). It only compares names, so no filter can run.
        let args = ["check-ignore", "-z", "--stdin"];
        let input: String = paths.iter().map(|path| format!("./{path}\0")).collect();
        let output = run_with_input(command_in(repo, &args, &[]), Some(input.as_bytes())).await?;
        if output.code == Some(1) {
            return Ok(HashSet::new()); // none of them
        }
        Ok(String::from_utf8_lossy(&output.ok()?)
            .split('\0')
            .filter_map(|path| path.strip_prefix("./"))
            .map(str::to_owned)
            .collect())
    })
    .await
}

/// Whether git tracks any file in the `/`-separated folder `path` of `repo`, which must be
/// the repository's top folder. Only reads the index, so no filter can run.
pub async fn tracks_any(repo: &Path, path: &str, limit: Duration) -> AppResult<bool> {
    with_timeout(limit, async {
        let top = run_in(repo, &["rev-parse", "--show-toplevel"], &[]).await?;
        ensure_top_level(repo, &top.ok()?)?;
        // Literal, so `*` or `:(…)` in a name has no special meaning. One file is enough.
        let args = ["--literal-pathspecs", "ls-files", "-z", "--", path];
        let output = run_limited(command_in(repo, &args, &[]), None, 4096).await?;
        Ok(!output.ok()?.is_empty())
    })
    .await
}

/// `core.worktree` can point git at any folder. Only accept the project folder itself.
fn ensure_top_level(repo: &Path, output: &[u8]) -> AppResult<()> {
    let text = String::from_utf8_lossy(output);
    let top = crate::security::paths::resolve(Path::new(text.trim_end_matches(['\r', '\n'])))?;
    let same = crate::security::paths::is_within(&top, repo)
        && crate::security::paths::is_within(repo, &top);
    if same {
        Ok(())
    } else {
        Err(failed(
            "This repository's files are in a different folder, so DevLab doesn't read it.",
        ))
    }
}

/// Settings that turn off every filter driver the repository itself configures. Drivers
/// from the user's own config, such as Git LFS, keep working.
async fn filter_overrides(repo: &Path) -> AppResult<Vec<(String, String)>> {
    let args = [
        "config",
        "-z",
        "--show-scope",
        "--name-only",
        "--get-regexp",
        r"^filter\.",
    ];
    let output = run_in(repo, &args, &[]).await?;
    if output.code == Some(1) {
        return Ok(Vec::new()); // no filters at all
    }
    Ok(overrides_for(&output.ok()?))
}

/// Parses `scope NUL name NUL …`.
fn overrides_for(output: &[u8]) -> Vec<(String, String)> {
    let text = String::from_utf8_lossy(output);
    let mut fields = text.split('\0');
    let mut drivers: Vec<&str> = Vec::new();
    while let (Some(scope), Some(name)) = (fields.next(), fields.next()) {
        let trusted = matches!(scope, "system" | "global" | "command");
        // "filter.<driver>.<key>"; the driver itself may contain dots.
        let driver = name.rsplit_once('.').map(|(driver, _)| driver);
        if let (false, Some(driver)) = (trusted, driver) {
            if !drivers.contains(&driver) {
                drivers.push(driver);
            }
        }
    }
    drivers
        .iter()
        .flat_map(|driver| {
            [
                (format!("{driver}.clean"), String::new()),
                (format!("{driver}.process"), String::new()),
                (format!("{driver}.required"), "false".to_string()),
            ]
        })
        .collect()
}

/// Parses `git status --porcelain=v2 --branch -z`.
fn parse_status(output: &[u8]) -> Status {
    let text = String::from_utf8_lossy(output);
    let mut status = Status {
        has_commits: true,
        ..Status::default()
    };
    let mut records = text.split('\0');
    while let Some(record) = records.next() {
        let Some((kind, rest)) = record.split_once(' ') else {
            continue;
        };
        // The path is the last field and may contain spaces.
        let path = match kind {
            "#" => {
                parse_header(rest, &mut status);
                continue;
            }
            "1" => rest.splitn(8, ' ').nth(7),
            "2" => {
                records.next(); // the path before the rename
                rest.splitn(9, ' ').nth(8)
            }
            "u" => rest.splitn(10, ' ').nth(9),
            "?" => Some(rest),
            _ => continue,
        };
        if kind == "?" {
            status.untracked += 1;
        } else {
            status.dirty += 1;
        }
        status.changed_paths.extend(path.map(str::to_owned));
    }
    status
}

fn parse_header(header: &str, status: &mut Status) {
    match header.split_once(' ') {
        Some(("branch.oid", "(initial)")) => status.has_commits = false,
        Some(("branch.head", "(detached)")) => status.detached = true,
        Some(("branch.head", name)) => status.branch = Some(name.to_string()),
        Some(("stash", count)) => status.stashes = count.parse().unwrap_or(0),
        Some(("branch.ab", counts)) => {
            for count in counts.split(' ') {
                if let Some(ahead) = count.strip_prefix('+') {
                    status.ahead = ahead.parse().unwrap_or(0);
                } else if let Some(behind) = count.strip_prefix('-') {
                    status.behind = behind.parse().unwrap_or(0);
                }
            }
        }
        _ => {}
    }
}

/// Parses `%ct%x1f%s`. The time is in seconds, so there is no time zone to get wrong.
fn parse_commit(output: &[u8]) -> AppResult<Commit> {
    let text = String::from_utf8_lossy(output);
    let parsed = text
        .trim_end()
        .split_once('\x1f')
        .and_then(|(time, subject)| {
            let seconds = u64::try_from(time.parse::<i64>().ok()?.max(0)).ok()?;
            Some(Commit {
                time_ms: seconds.checked_mul(1000)?,
                subject: subject.to_string(),
            })
        });
    parsed.ok_or_else(|| failed("Git returned a commit DevLab can't read."))
}

/// Removes passwords, tokens and query strings from a remote URL (AGENTS.md rule 5).
/// An HTTP username is removed too, because it can be a token. When a URL is unclear this
/// removes too much rather than too little.
pub fn strip_credentials(url: &str) -> String {
    if let Some((scheme, rest)) = url.split_once("://") {
        let rest = rest.split(['?', '#']).next().unwrap_or_default();
        let authority = rest.split(['/', '\\']).next().unwrap_or_default();
        let (user, location) = if let Some((user, host)) = authority.rsplit_once('@') {
            (user, format!("{host}{}", &rest[authority.len()..]))
        } else if has_plain_host(authority) {
            return format!("{scheme}://{rest}");
        } else {
            // Probably a password that contains "/": "user:pa/ss@host/path".
            let location = rest.rsplit_once('@').map_or("", |(_, after)| after);
            ("", location.to_string())
        };
        // An SSH username ("git") isn't a secret and is part of the address.
        let name = user.split(':').next().unwrap_or_default();
        if scheme.to_ascii_lowercase().ends_with("ssh") && !name.is_empty() {
            return format!("{scheme}://{name}@{location}");
        }
        return format!("{scheme}://{location}");
    }

    // "helper::address" runs a program; its arguments can be anything.
    if let Some((helper, _)) = url.split_once("::") {
        return format!("{helper}::…");
    }

    // "git@host:path". A local path can contain "@" too, but only after a slash.
    match url.split_once('@') {
        Some((user, location)) if !user.contains(['/', '\\']) => {
            let name = user.split(':').next().unwrap_or_default();
            format!("{name}@{location}")
        }
        _ => url.to_string(),
    }
}

/// "host", "host:443", "[::1]:443" or nothing (as in file:///path).
fn has_plain_host(authority: &str) -> bool {
    if authority.starts_with('[') {
        return true;
    }
    match authority.split_once(':') {
        Some((_, port)) => port.chars().all(|c| c.is_ascii_digit()),
        None => true,
    }
}

/// Like [`clean_message`], but keeps the lines. For the output of hooks: the end of it
/// usually says what went wrong.
fn clean_lines(text: &str) -> String {
    let lines: Vec<String> = text
        .lines()
        .map(|line| {
            let visible: String = line
                .chars()
                .filter(|c| !c.is_control() || *c == '\t')
                .collect();
            let indent: String = visible.chars().take_while(|c| c.is_whitespace()).collect();
            indent + &clean_words(&visible)
        })
        .collect();
    let text = lines.join("\n").trim_matches('\n').to_string();
    let skip = text.chars().count().saturating_sub(MAX_DETAIL_CHARS);
    text.chars().skip(skip).collect()
}

/// Git's error text, made safe to show and store: no credentials, one line, limited length.
fn clean_message(stderr: &str) -> String {
    clean_words(stderr).chars().take(MAX_ERROR_CHARS).collect()
}

fn clean_words(text: &str) -> String {
    let words: Vec<String> = text
        .split_whitespace()
        .map(|word| {
            if word.contains("://") || word.contains('@') {
                let quotes: &[char] = &['\'', '"', '`', ',', ';', ':', '(', ')'];
                strip_credentials(word.trim_matches(quotes))
            } else {
                word.to_string()
            }
        })
        .collect();
    words.join(" ")
}

#[cfg(test)]
pub(crate) mod tests;

#[cfg(test)]
mod init_tests;
