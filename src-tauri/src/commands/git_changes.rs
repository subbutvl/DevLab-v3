//! The Git tab (SPEC-phase-2.md §4). Reading needs no trust, because it runs nothing from
//! the repository. Writing does: see `crate::git::write`.

use super::project_dir;
use crate::error::{AppError, AppResult};
use crate::git::changes::{self, Changes, Diff};
use crate::git::history::{self, CommitInfo, LogPage, Start};
use crate::git::write::{self, WriteLocks};
use crate::security::roots::RootsStore;
use crate::security::trusted::{self, Trusted, TrustedRepos};
use serde::Serialize;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

#[derive(Debug, Serialize)]
pub struct RepoChanges {
    #[serde(flatten)]
    changes: Changes,
    /// DevLab may change this repository.
    trusted: bool,
}

/// The project folder, which must be a repository itself.
pub(super) fn repo_dir(project: &str, roots: &RootsStore) -> AppResult<PathBuf> {
    let dir = project_dir(project, &roots.allowed_paths()?)?;
    if super::git::has_git(&dir) {
        Ok(dir)
    } else {
        Err(AppError::not_found("This project isn't a git repository."))
    }
}

pub(super) fn trusted_repo(
    project: &str,
    roots: &RootsStore,
    trusted: &TrustedRepos,
) -> AppResult<Trusted> {
    trusted.check(&repo_dir(project, roots)?)
}

#[tauri::command]
pub async fn git_changes(
    roots: State<'_, RootsStore>,
    trusted: State<'_, TrustedRepos>,
    project: String,
) -> AppResult<RepoChanges> {
    let dir = repo_dir(&project, &roots)?;
    Ok(RepoChanges {
        changes: changes::read(&dir).await?,
        trusted: trusted.check(&dir).is_ok(),
    })
}

#[tauri::command]
pub async fn git_diff(
    roots: State<'_, RootsStore>,
    project: String,
    path: String,
    original: Option<String>,
    staged: bool,
) -> AppResult<Diff> {
    let dir = repo_dir(&project, &roots)?;
    changes::diff(&dir, &path, original.as_deref(), staged).await
}

/// Where the history starts now, and the names of branches and tags.
#[tauri::command]
pub async fn git_history_start(
    roots: State<'_, RootsStore>,
    project: String,
    all: bool,
) -> AppResult<Start> {
    history::start(&repo_dir(&project, &roots)?, all).await
}

/// One page of commits. `start` comes from `git_history_start`.
#[tauri::command]
pub async fn git_log(
    roots: State<'_, RootsStore>,
    project: String,
    start: Vec<String>,
    skip: usize,
) -> AppResult<LogPage> {
    history::log(&repo_dir(&project, &roots)?, &start, skip).await
}

#[tauri::command]
pub async fn git_commit_info(
    roots: State<'_, RootsStore>,
    project: String,
    hash: String,
) -> AppResult<CommitInfo> {
    history::commit(&repo_dir(&project, &roots)?, &hash).await
}

#[tauri::command]
pub async fn git_commit_diff(
    roots: State<'_, RootsStore>,
    project: String,
    hash: String,
    path: String,
    original: Option<String>,
) -> AppResult<Diff> {
    let dir = repo_dir(&project, &roots)?;
    history::diff(&dir, &hash, &path, original.as_deref()).await
}

#[tauri::command]
pub async fn git_stage(
    roots: State<'_, RootsStore>,
    trusted: State<'_, TrustedRepos>,
    locks: State<'_, WriteLocks>,
    project: String,
    paths: Vec<String>,
) -> AppResult<()> {
    let repo = trusted_repo(&project, &roots, &trusted)?;
    let _lock = locks.lock(&repo)?;
    write::stage(&repo, &paths).await
}

#[tauri::command]
pub async fn git_unstage(
    roots: State<'_, RootsStore>,
    trusted: State<'_, TrustedRepos>,
    locks: State<'_, WriteLocks>,
    project: String,
    paths: Vec<String>,
) -> AppResult<()> {
    let repo = trusted_repo(&project, &roots, &trusted)?;
    let _lock = locks.lock(&repo)?;
    write::unstage(&repo, &paths).await
}

/// Returns the short hash of the new commit.
#[tauri::command]
pub async fn git_commit(
    roots: State<'_, RootsStore>,
    trusted: State<'_, TrustedRepos>,
    locks: State<'_, WriteLocks>,
    project: String,
    subject: String,
    body: String,
) -> AppResult<String> {
    let repo = trusted_repo(&project, &roots, &trusted)?;
    let _lock = locks.lock(&repo)?;
    write::commit(&repo, &subject, &body).await
}

/// Asks in a native dialog, which the webview can't answer. Returns whether the repository
/// is trusted now. Async, so the dialog doesn't block the main thread.
#[tauri::command]
pub async fn git_trust(
    app: AppHandle,
    roots: State<'_, RootsStore>,
    trusted: State<'_, TrustedRepos>,
    project: String,
) -> AppResult<bool> {
    let dir = repo_dir(&project, &roots)?;
    if trusted.check(&dir).is_ok() {
        return Ok(true);
    }
    let confirmed = app
        .dialog()
        .message(trusted::confirmation(&dir))
        .title("Trust this repository?")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Trust".to_string(),
            "Cancel".to_string(),
        ))
        .blocking_show();
    if confirmed {
        trusted.add(&dir)?;
    }
    Ok(confirmed)
}

#[tauri::command]
pub fn git_trusted_list(trusted: State<'_, TrustedRepos>) -> AppResult<Vec<PathBuf>> {
    trusted.list()
}

/// Takes a path from `git_trusted_list`. It only takes a permission away.
#[tauri::command]
pub fn git_untrust(trusted: State<'_, TrustedRepos>, path: String) -> AppResult<()> {
    trusted.remove(Path::new(&path))
}
