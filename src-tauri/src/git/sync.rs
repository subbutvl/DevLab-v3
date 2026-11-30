//! Fetch, pull, push, and switching and creating branches (SPEC-phase-2.md §5). Like all
//! writes, they need a [`Trusted`] repository (ADR-0008).
//!
//! **No work may be lost.** Git's own settings and defaults don't guarantee that: switching
//! and pulling overwrite ignored files (such as `.env`), and settings can make a fetch
//! replace local branches or delete tags, and a pull stash changes. `refs` refuses what
//! can't be turned off; the options here turn off the rest. Each has a test.

use super::process::{self, Progress, Stop};
use super::refs::{self, Refs};
use super::write::write_command;
use super::{changes, clean_lines, failed, run_in, with_timeout, Output};
use crate::error::{AppError, AppResult, ErrorCode};
use crate::security::trusted::Trusted;
use std::path::Path;
use std::time::Duration;
use tokio::process::Command;
use tokio::sync::Notify;

/// The time limit of each network command.
const NETWORK_TIMEOUT: Duration = Duration::from_secs(5 * 60);
/// Changing the files. Filters such as Git LFS may have to download them first.
const FILES_TIMEOUT: Duration = Duration::from_secs(10 * 60);
const MAX_OUTPUT: u64 = 256 * 1024;

pub const PROTOCOLS: &str = "https:ssh";
/// Tests use remotes in temporary folders, and never the network.
#[cfg(test)]
const ALLOWED: &str = "https:ssh:file";
#[cfg(not(test))]
const ALLOWED: &str = PROTOCOLS;

type OnProgress<'a> = &'a mut (dyn FnMut(Progress) + Send);

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Pulled {
    UpToDate,
    Updated,
}

/// Can use the network, but never asks for anything: nobody could see the question.
fn command(repo: &Trusted, args: &[&str]) -> Command {
    let mut command = write_command(repo, args);
    command
        .env("GIT_ALLOW_PROTOCOL", ALLOWED)
        // Empty turns off every program that git could ask with, also `core.askPass`.
        .env("GIT_ASKPASS", "")
        // SSH asks on its own. This makes it use a program that doesn't exist, so it fails
        // instead. Unlike `GIT_SSH_COMMAND`, it keeps the user's `core.sshCommand`.
        .env("SSH_ASKPASS", "devlab-never-asks")
        .env("SSH_ASKPASS_REQUIRE", "force");
    command
}

fn conflict(message: impl Into<String>) -> AppError {
    AppError::new(ErrorCode::Conflict, message.into())
}

/// The whole output, for the details of an error. Progress isn't part of it.
fn details(output: &Output) -> String {
    let text = format!(
        "{}\n{}",
        String::from_utf8_lossy(&output.stdout),
        output.stderr
    );
    let lines: Vec<&str> = text
        .lines()
        .map(|line| {
            line.rsplit('\r')
                .find(|part| !part.is_empty())
                .unwrap_or("")
        })
        .collect();
    clean_lines(&lines.join("\n"))
}

/// Runs a network command. It stops after the time limit, or when cancelled.
async fn network(
    repo: &Trusted,
    args: &[&str],
    cancel: &Notify,
    on_progress: OnProgress<'_>,
) -> AppResult<Output> {
    let run = process::run(
        command(repo, args),
        Stop::Everything,
        None,
        MAX_OUTPUT,
        on_progress,
    );
    tokio::select! {
        output = with_timeout(NETWORK_TIMEOUT, run) => output,
        () = cancel.notified() => Err(AppError::new(ErrorCode::Cancelled, "Cancelled.")),
    }
}

/// Runs a command that changes the files. It can't be cancelled, because stopping halfway
/// would leave a mix of both versions.
async fn change_files(repo: &Trusted, args: &[&str], message: &str) -> AppResult<()> {
    let mut ignore = |_| {};
    let run = process::run(
        command(repo, args),
        Stop::Everything,
        None,
        MAX_OUTPUT,
        &mut ignore,
    );
    let output = with_timeout(FILES_TIMEOUT, run).await?;
    if output.code == Some(0) {
        return Ok(());
    }
    Err(failed(message).with_detail(details(&output)))
}

/// The state now, if `branch` (as the user saw it) is still the current one.
async fn read_on(repo: &Trusted, branch: &str) -> AppResult<Refs> {
    let refs = refs::read(repo.path()).await?;
    if refs.current.as_deref() == Some(branch) {
        Ok(refs)
    } else {
        Err(conflict(
            "Another branch is checked out by now. Check it and try again.",
        ))
    }
}

async fn fetch_remote(
    repo: &Trusted,
    refs: &Refs,
    cancel: &Notify,
    on_progress: OnProgress<'_>,
) -> AppResult<()> {
    if let Some(problem) = &refs.fetch_problem {
        return Err(conflict(format!("{problem}.")));
    }
    let Some(remote) = &refs.fetch_from else {
        return Err(conflict("There is no remote to fetch from."));
    };
    let args = [
        "fetch",
        "--progress",
        // Settings can make a fetch delete tags that only exist here.
        "--no-prune",
        "--no-prune-tags",
        "--no-recurse-submodules",
        remote,
    ];
    let output = network(repo, &args, cancel, on_progress).await?;
    if output.code == Some(0) {
        return Ok(());
    }
    Err(failed("Couldn't fetch from the remote.").with_detail(details(&output)))
}

/// Updates what git knows about the remote. Branches and files here don't change.
pub async fn fetch(repo: &Trusted, cancel: &Notify, on_progress: OnProgress<'_>) -> AppResult<()> {
    let refs = refs::read(repo.path()).await?;
    fetch_remote(repo, &refs, cancel, on_progress).await
}

/// Fetches, then moves `branch` forward if that's all it takes. It never merges. Only
/// fetching can be cancelled.
pub async fn pull(
    repo: &Trusted,
    branch: &str,
    cancel: &Notify,
    on_progress: OnProgress<'_>,
) -> AppResult<Pulled> {
    let before = read_on(repo, branch).await?;
    if let Some(problem) = &before.pull_problem {
        return Err(conflict(format!("{problem}.")));
    }
    fetch_remote(repo, &before, cancel, on_progress).await?;

    let refs = read_on(repo, branch).await?;
    if let Some(problem) = &refs.pull_problem {
        return Err(conflict(format!("{problem}.")));
    }
    let Some(upstream) = refs.upstream.filter(|upstream| !upstream.gone) else {
        return Err(conflict("The remote branch doesn't exist any more."));
    };
    if upstream.behind == 0 {
        return Ok(Pulled::UpToDate);
    }
    if upstream.ahead > 0 {
        return Err(conflict(
            "Both sides have new commits, so they have to be merged or rebased.",
        ));
    }
    let args = [
        "merge",
        "--ff-only",
        // Git overwrites ignored files by default.
        "--no-overwrite-ignore",
        // Settings can turn these on.
        "--no-autostash",
        "--no-squash",
        "--no-stat",
        &upstream.tracking,
    ];
    let message =
        "Git fetched the new commits, but couldn't update your files. They didn't change.";
    change_files(repo, &args, message).await?;
    Ok(Pulled::Updated)
}

/// Pushes `branch` to the remote branch with the same name, and nothing else. `first` is
/// whether the user confirmed the first push, which also makes `branch` follow it.
pub async fn push(
    repo: &Trusted,
    branch: &str,
    first: bool,
    cancel: &Notify,
    on_progress: OnProgress<'_>,
) -> AppResult<()> {
    let refs = read_on(repo, branch).await?;
    if let Some(problem) = &refs.push_problem {
        return Err(conflict(format!("{problem}.")));
    }
    let Some(target) = refs.push_to else {
        return Err(conflict("There is nowhere to push this branch."));
    };
    if target.first != first {
        return Err(conflict(
            "The remote branch is different by now. Check it and try again.",
        ));
    }
    // Without a `+`, git refuses to remove commits from the remote.
    let refspec = format!("refs/heads/{branch}:refs/heads/{}", target.branch);
    let mut args = vec![
        "push",
        "--porcelain",
        "--progress",
        // Settings can make it push more than this branch.
        "--no-follow-tags",
        "--recurse-submodules=no",
    ];
    if first {
        args.push("--set-upstream");
    }
    args.extend([target.remote.as_str(), refspec.as_str()]);
    let output = network(repo, &args, cancel, on_progress)
        .await
        .map_err(|error| match error.code {
            ErrorCode::Cancelled | ErrorCode::Timeout => {
                let text = "The remote may already have the commits. Fetch to check.";
                AppError::new(error.code, format!("{} {text}", error.message))
            }
            _ => error,
        })?;
    if output.code == Some(0) {
        return Ok(());
    }
    // Part of the machine-readable output, so it's never translated.
    if String::from_utf8_lossy(&output.stdout).contains("[rejected]") {
        return Err(
            conflict("The remote has commits that you don't have. Pull first.")
                .with_detail(details(&output)),
        );
    }
    Err(
        failed("Couldn't push. A hook or the remote may have stopped it.")
            .with_detail(details(&output)),
    )
}

/// Why `name` can't be a branch name. Git decides, except that it must not be an option or
/// shorthand for another branch. Git can create `@`, but can't switch back to it.
async fn check_name(repo: &Path, name: &str) -> AppResult<()> {
    let invalid = || AppError::invalid_input("Git doesn't allow this branch name.");
    if name.is_empty()
        || name == "@"
        || name.len() > 200
        || name.starts_with('-')
        || name.contains('\0')
    {
        return Err(invalid());
    }
    let output = run_in(repo, &["check-ref-format", "--branch", name], &[]).await?;
    // It replaces shorthand such as `@{-1}` with the branch's name.
    if output.code == Some(0) && output.stdout.strip_suffix(b"\n") == Some(name.as_bytes()) {
        Ok(())
    } else {
        Err(invalid())
    }
}

/// On Windows and macOS, `Main` and `main` can be the same file.
fn check_new(refs: &Refs, name: &str) -> AppResult<()> {
    let lower = name.to_lowercase();
    let mut local = refs
        .branches
        .iter()
        .filter(|branch| branch.remote.is_none());
    match local.find(|branch| branch.name.to_lowercase() == lower) {
        Some(branch) => Err(conflict(format!(
            "There is already a branch called “{}”.",
            branch.name
        ))),
        None => Ok(()),
    }
}

fn check_operation(refs: &Refs) -> AppResult<()> {
    if refs.operation.is_some() {
        return Err(conflict(
            "A merge, rebase, cherry-pick or revert is in progress. Finish it first.",
        ));
    }
    Ok(())
}

/// Switches to a branch from [`refs::read`]. For a remote branch, this creates a local one
/// that follows it. With changes, the user has to confirm first. Git keeps them, and
/// refuses if a file would be overwritten.
pub async fn switch(repo: &Trusted, reference: &str, confirmed: bool) -> AppResult<()> {
    let refs = refs::read(repo.path()).await?;
    check_operation(&refs)?;
    let found = refs.branches.iter().find(|b| b.reference == reference);
    let Some(branch) = found else {
        return Err(AppError::not_found("This branch doesn't exist any more."));
    };
    check_name(repo.path(), &branch.name).await?;
    if !confirmed && changes::read(repo.path()).await?.total > 0 {
        return Err(conflict(
            "There are uncommitted changes now. Check them and try again.",
        ));
    }

    let mut args = vec![
        "switch",
        "--quiet",
        // Only this branch, and never another one that git guesses.
        "--no-guess",
        // Git overwrites ignored files by default.
        "--no-overwrite-ignore",
        "--no-recurse-submodules",
    ];
    if branch.remote.is_some() {
        check_new(&refs, &branch.name)?;
        args.extend(["--create", &branch.name, "--track", reference]);
    } else {
        args.push(&branch.name);
    }
    let message = "Git couldn't switch to this branch. Nothing was overwritten.";
    change_files(repo, &args, message).await
}

/// Creates a branch from the current commit and switches to it. The files don't change.
pub async fn create(repo: &Trusted, name: &str) -> AppResult<()> {
    check_name(repo.path(), name).await?;
    let refs = refs::read(repo.path()).await?;
    check_operation(&refs)?;
    check_new(&refs, name)?;
    // A setting can make it follow the current branch, and push to it.
    let args = ["switch", "--quiet", "--no-track", "--create", name];
    change_files(repo, &args, "Git couldn't create this branch.").await
}

#[cfg(test)]
#[path = "sync_tests.rs"]
mod tests;
