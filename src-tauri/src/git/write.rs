//! Commands that change a repository (ADR-0008). They run its hooks and filters, so every
//! function needs a [`Trusted`] repository. Only `TrustedRepos::check` can create one, so
//! a write that skips the trust check doesn't compile.

use super::changes::{self, Changes};
use super::process::{self, Stop};
use super::{base_command, clean_lines, failed, run_in, set_repo, with_timeout, Output};
use crate::error::{AppError, AppResult, ErrorCode};
use crate::files::check_relative;
use crate::security::trusted::Trusted;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;
use tokio::process::Command;
use tokio::sync::Notify;

pub(super) const INDEX_TIMEOUT: Duration = Duration::from_secs(120);
/// Hooks can run a whole test suite.
const COMMIT_TIMEOUT: Duration = Duration::from_secs(10 * 60);
const MAX_OUTPUT: u64 = 256 * 1024;
const MAX_SUBJECT_CHARS: usize = 500;
const MAX_BODY_BYTES: usize = 64 * 1024;

/// Unlike reads, writes keep the repository's hooks, filters and signing.
const WRITE_CONFIG: &[(&str, &str)] = &[
    ("core.fsmonitor", "false"),
    ("safe.bareRepository", "explicit"),
    // Never make up an identity from the computer's name.
    ("user.useConfigOnly", "true"),
];

/// One write at a time in each repository, and how to cancel it.
#[derive(Debug, Default)]
pub struct WriteLocks(Mutex<HashMap<PathBuf, Arc<Notify>>>);

#[derive(Debug)]
pub struct WriteLock<'a> {
    locks: &'a WriteLocks,
    repo: PathBuf,
    cancel: Arc<Notify>,
}

impl WriteLock<'_> {
    /// Only network commands use this. The others can't be cancelled.
    pub fn cancelled(&self) -> &Notify {
        &self.cancel
    }
}

impl WriteLocks {
    pub fn lock(&self, repo: &Trusted) -> AppResult<WriteLock<'_>> {
        let repo = repo.path().to_path_buf();
        let mut busy = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        if busy.contains_key(&repo) {
            return Err(AppError::new(
                ErrorCode::Conflict,
                "DevLab is already changing this repository. Wait for it to finish.",
            ));
        }
        let cancel = Arc::new(Notify::new());
        busy.insert(repo.clone(), Arc::clone(&cancel));
        Ok(WriteLock {
            locks: self,
            repo,
            cancel,
        })
    }

    /// Returns false if nothing runs in this repository.
    pub fn cancel(&self, repo: &Path) -> bool {
        let busy = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        // Keeps the request if the command is only just starting.
        busy.get(repo).map(|cancel| cancel.notify_one()).is_some()
    }
}

impl Drop for WriteLock<'_> {
    fn drop(&mut self) {
        let mut busy = self.locks.0.lock().unwrap_or_else(PoisonError::into_inner);
        busy.remove(&self.repo);
    }
}

/// Not the read command: hooks get the normal language, locks and protocols.
pub(super) fn write_command(repo: &Trusted, args: &[&str]) -> Command {
    let mut command = base_command(&[], WRITE_CONFIG.iter().copied());
    set_repo(&mut command, repo.path(), args);
    // Nothing may wait for an editor that nobody can see.
    command
        .env("GIT_EDITOR", ":")
        .env("GIT_SEQUENCE_EDITOR", ":");
    command
}

pub(super) async fn write(
    repo: &Trusted,
    args: &[&str],
    input: &[u8],
    limit: Duration,
    message: &str,
) -> AppResult<()> {
    let command = write_command(repo, args);
    let mut ignore = |_| {};
    let run = process::run(
        command,
        Stop::Everything,
        Some(input),
        MAX_OUTPUT,
        &mut ignore,
    );
    let output: Output = with_timeout(limit, run)
        .await
        .map_err(|error| match error.code {
            ErrorCode::Timeout => AppError::new(
                ErrorCode::Timeout,
                "Git took too long, so DevLab stopped it.",
            ),
            _ => error,
        })?;
    if output.code == Some(0) {
        return Ok(());
    }
    let mut text = String::from_utf8_lossy(&output.stdout).into_owned();
    text.push('\n');
    text.push_str(&output.stderr);
    Err(failed(message).with_detail(clean_lines(&text)))
}

/// Checks that each path really is a change of this kind, right before changing it. A
/// folder, a pattern or a file without changes is refused, and so is a conflict: staging it
/// would mark it as resolved.
fn check_paths(
    found: &Changes,
    paths: &[String],
    allowed: impl Fn(&changes::Change) -> bool,
) -> AppResult<()> {
    if paths.is_empty() || paths.len() > 2 * changes::MAX_CHANGES {
        return Err(AppError::invalid_input("Choose which files to change."));
    }
    let known: HashSet<&str> = found
        .changes
        .iter()
        .filter(|change| !change.conflict && allowed(change))
        .flat_map(|change| [Some(change.path.as_str()), change.original.as_deref()])
        .flatten()
        .collect();
    for path in paths {
        check_relative(path)?;
        if !known.contains(path.as_str()) {
            return Err(AppError::new(
                ErrorCode::Conflict,
                "The changes are different by now. Check them and try again.",
            )
            .with_detail(path));
        }
    }
    Ok(())
}

/// Through stdin, so there is no limit on their number, and none can act as an option.
fn path_input(paths: &[String]) -> Vec<u8> {
    paths
        .iter()
        .flat_map(|path| path.bytes().chain([0]))
        .collect()
}

/// Stages exactly these files, including deleted ones. For a rename, pass both names.
pub async fn stage(repo: &Trusted, paths: &[String]) -> AppResult<()> {
    let found = changes::read(repo.path()).await?;
    check_paths(&found, paths, |change| {
        change.untracked || change.unstaged.is_some()
    })?;
    let args = [
        "--literal-pathspecs",
        "add",
        "--all",
        "--pathspec-from-file=-",
        "--pathspec-file-nul",
    ];
    let message = "Couldn't stage the changes.";
    write(repo, &args, &path_input(paths), INDEX_TIMEOUT, message).await
}

/// Unstages exactly these files. The files themselves don't change. `reset` also works
/// before the first commit; `restore --staged` doesn't.
pub async fn unstage(repo: &Trusted, paths: &[String]) -> AppResult<()> {
    let found = changes::read(repo.path()).await?;
    check_paths(&found, paths, |change| change.staged.is_some())?;
    let args = [
        "--literal-pathspecs",
        "reset",
        "--quiet",
        "--pathspec-from-file=-",
        "--pathspec-file-nul",
    ];
    let message = "Couldn't unstage the changes.";
    write(repo, &args, &path_input(paths), INDEX_TIMEOUT, message).await
}

/// Why a commit isn't possible right now.
fn commit_problem(found: &Changes) -> Option<&'static str> {
    if found.operation.is_some() {
        Some("A merge, rebase, cherry-pick or revert is in progress. Finish it first.")
    } else if found.changes.iter().any(|change| change.conflict) {
        Some("There are conflicts. Resolve them first.")
    } else if !found.changes.iter().any(|change| change.staged.is_some()) {
        Some("Nothing is staged.")
    } else if found.identity.is_none() {
        Some("Git doesn't know your name and email yet.")
    } else {
        None
    }
}

fn commit_message(subject: &str, body: &str) -> AppResult<String> {
    let subject = subject.trim();
    let body = body.trim();
    if subject.is_empty() {
        return Err(AppError::invalid_input("Enter a commit message."));
    }
    if subject.contains(['\n', '\r', '\0'])
        || subject.chars().count() > MAX_SUBJECT_CHARS
        || body.contains('\0')
        || body.len() > MAX_BODY_BYTES
    {
        return Err(AppError::invalid_input(
            "This message is too long, or contains characters git can't store.",
        ));
    }
    let body = body.replace("\r\n", "\n");
    Ok(if body.is_empty() {
        format!("{subject}\n")
    } else {
        format!("{subject}\n\n{body}\n")
    })
}

/// Commits what is staged, and nothing else. Hooks and signing run as usual. Returns the
/// short hash of the new commit.
pub async fn commit(repo: &Trusted, subject: &str, body: &str) -> AppResult<String> {
    let message = commit_message(subject, body)?;
    let found = changes::read(repo.path()).await?;
    if let Some(problem) = commit_problem(&found) {
        return Err(AppError::new(ErrorCode::Conflict, problem));
    }
    // Keeps lines that start with `#`, which would be comments in an editor.
    let args = ["commit", "--quiet", "--cleanup=whitespace", "--file=-"];
    let failure = "Git didn't create the commit. A hook may have stopped it.";
    write(repo, &args, message.as_bytes(), COMMIT_TIMEOUT, failure).await?;
    let hash = run_in(repo.path(), &["rev-parse", "--short", "HEAD"], &[]).await?;
    Ok(String::from_utf8_lossy(&hash.ok()?).trim().to_string())
}

#[cfg(test)]
#[path = "write_tests.rs"]
mod tests;
