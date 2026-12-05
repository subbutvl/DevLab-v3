//! `git_version` / `git_summary`: read-only git information (SPEC-phase-1.md §8). See
//! `crate::git` for how git is kept from running a repository's own programs.

use super::project_dir;
use crate::activity;
use crate::error::{AppError, AppResult, ErrorCode};
use crate::git::{self, RepoInfo};
use crate::scanner::SkipDirs;
use crate::security::roots::RootsStore;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::State;
use tokio::sync::Semaphore;

/// Repositories read at the same time, however many the webview asks for.
const MAX_CONCURRENT: usize = 8;

pub struct GitLimiter(Semaphore);

impl Default for GitLimiter {
    fn default() -> Self {
        Self(Semaphore::new(MAX_CONCURRENT))
    }
}

/// Times are in milliseconds since the Unix epoch; `src/lib/ipc` converts them to ISO 8601.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitSummary {
    pub branch: Option<String>,
    pub detached: bool,
    pub last_commit_ms: Option<u64>,
    pub last_commit_message: Option<String>,
    pub dirty_count: u32,
    pub untracked_count: u32,
    /// Never contains credentials.
    pub remote_url: Option<String>,
    pub ahead: u32,
    pub behind: u32,
    /// Commits that exist only on this machine, up to `git::MAX_UNPUSHED`. None if unknown.
    pub unpushed_count: Option<u32>,
    pub stash_count: u32,
    /// Newest uncommitted change. Used for activity.
    pub newest_change_ms: Option<u64>,
}

/// None if the folder isn't a repository.
async fn summarize(dir: PathBuf, skip: SkipDirs, limit: Duration) -> AppResult<Option<GitSummary>> {
    if !has_git(&dir) {
        return Ok(None);
    }
    let RepoInfo {
        status,
        last_commit,
        remote_url,
        unpushed,
    } = git::repo_info(&dir, limit).await?;

    let changed = status.changed_paths;
    let newest_change_ms = tauri::async_runtime::spawn_blocking(move || {
        activity::newest_change(&dir, &changed, &skip)
    })
    .await
    .map_err(|error| {
        AppError::new(ErrorCode::Io, "Couldn't check the changed files.")
            .with_detail(error.to_string())
    })?;

    let (last_commit_ms, last_commit_message) = last_commit
        .map(|commit| (commit.time_ms, commit.subject))
        .unzip();
    Ok(Some(GitSummary {
        branch: status.branch,
        detached: status.detached,
        last_commit_ms,
        last_commit_message,
        dirty_count: status.dirty,
        untracked_count: status.untracked,
        remote_url,
        ahead: status.ahead,
        behind: status.behind,
        unpushed_count: unpushed,
        stash_count: status.stashes,
        newest_change_ms,
    }))
}

/// `.git` is a folder, or a file in worktrees and submodules. Links don't count, the same
/// as in the scanner.
pub(super) fn has_git(dir: &Path) -> bool {
    std::fs::symlink_metadata(dir.join(".git")).is_ok_and(|m| m.is_dir() || m.is_file())
}

/// The installed git version, or null if git is missing.
#[tauri::command]
pub async fn git_version() -> AppResult<Option<String>> {
    Ok(git::version().await)
}

#[tauri::command]
pub async fn git_summary(
    roots: State<'_, RootsStore>,
    limiter: State<'_, GitLimiter>,
    path: String,
    skip_dirs: Vec<String>,
) -> AppResult<Option<GitSummary>> {
    let dir = project_dir(&path, &roots.allowed_paths()?)?;
    let skip = SkipDirs::new(&skip_dirs)?;
    let _permit = limiter.0.acquire().await.map_err(|error| {
        AppError::new(ErrorCode::Io, "Git is unavailable.").with_detail(error.to_string())
    })?;
    summarize(dir, skip, git::SUMMARY_TIMEOUT).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn summary(dir: &Path) -> AppResult<Option<GitSummary>> {
        tauri::async_runtime::block_on(summarize(
            dir.to_path_buf(),
            SkipDirs::new(&[]).unwrap(),
            Duration::from_secs(60),
        ))
    }

    #[test]
    fn a_folder_without_git_has_no_summary() {
        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        assert_eq!(summary(&base).unwrap(), None);
    }

    #[test]
    fn summarizes_a_new_repository() {
        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        let status = std::process::Command::new("git")
            .arg("-C")
            .arg(&base)
            .args(["init", "-q"])
            .status()
            .unwrap();
        assert!(status.success());
        fs::write(base.join("a.txt"), "x").unwrap();

        let summary = summary(&base).unwrap().unwrap();
        assert_eq!((summary.dirty_count, summary.untracked_count), (0, 1));
        assert_eq!(summary.last_commit_ms, None);
        assert!(summary.newest_change_ms.is_some());
        assert!(summary.branch.is_some());
    }

    #[test]
    fn a_broken_repository_is_an_error() {
        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        fs::write(base.join(".git"), "nonsense").unwrap();
        assert_eq!(summary(&base).unwrap_err().code, ErrorCode::GitFailed);
    }
}
