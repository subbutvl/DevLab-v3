//! The Git tab (SPEC-phase-2.md §4). Reading needs no trust, because it runs nothing from
//! the repository. Writing does: see `crate::git::write`.

use super::{project_dir, work_dir};
use crate::error::{AppError, AppResult};
use crate::git::changes::{self, Changes, Diff};
use crate::git::history::{self, CommitInfo, LogPage, Start};
use crate::git::write::{self, WriteLocks};
use crate::security::roots::RootsStore;
use crate::security::trusted::{self, Trusted, TrustedRepos};
use serde::Serialize;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

#[derive(Debug, Serialize)]
pub struct RepoChanges {
    #[serde(flatten)]
    changes: Changes,
    /// DevLab may change this repository.
    trusted: bool,
}

/// The folder of a project or the library, which must be a repository itself.
pub(super) fn repo_dir(app: &AppHandle, project: &str) -> AppResult<PathBuf> {
    let dir = work_dir(app, project)?;
    if super::git::has_git(&dir) {
        Ok(dir)
    } else {
        Err(AppError::not_found("This project isn't a git repository."))
    }
}

pub(super) fn trusted_repo(app: &AppHandle, project: &str) -> AppResult<Trusted> {
    app.state::<TrustedRepos>().check(&repo_dir(app, project)?)
}

#[tauri::command]
pub async fn git_changes(
    app: AppHandle,
    trusted: State<'_, TrustedRepos>,
    project: String,
) -> AppResult<RepoChanges> {
    let dir = repo_dir(&app, &project)?;
    Ok(RepoChanges {
        changes: changes::read(&dir).await?,
        trusted: trusted.check(&dir).is_ok(),
    })
}

#[tauri::command]
pub async fn git_diff(
    app: AppHandle,
    project: String,
    path: String,
    original: Option<String>,
    staged: bool,
) -> AppResult<Diff> {
    let dir = repo_dir(&app, &project)?;
    changes::diff(&dir, &path, original.as_deref(), staged).await
}

/// Where the history starts now, and the names of branches and tags.
#[tauri::command]
pub async fn git_history_start(app: AppHandle, project: String, all: bool) -> AppResult<Start> {
    history::start(&repo_dir(&app, &project)?, all).await
}

/// One page of commits. `start` comes from `git_history_start`.
#[tauri::command]
pub async fn git_log(
    app: AppHandle,
    project: String,
    start: Vec<String>,
    skip: usize,
) -> AppResult<LogPage> {
    history::log(&repo_dir(&app, &project)?, &start, skip).await
}

#[tauri::command]
pub async fn git_commit_info(
    app: AppHandle,
    project: String,
    hash: String,
) -> AppResult<CommitInfo> {
    history::commit(&repo_dir(&app, &project)?, &hash).await
}

#[tauri::command]
pub async fn git_commit_diff(
    app: AppHandle,
    project: String,
    hash: String,
    path: String,
    original: Option<String>,
) -> AppResult<Diff> {
    let dir = repo_dir(&app, &project)?;
    history::diff(&dir, &hash, &path, original.as_deref()).await
}

/// Turns a project that isn't in a repository into one. Confirm it first. It needs no
/// trust, because nothing from the project runs. Not for the library.
#[tauri::command]
pub async fn git_init(app: AppHandle, project: String) -> AppResult<()> {
    let roots = app.state::<RootsStore>().allowed_paths()?;
    let dir = project_dir(&project, &roots)?;
    crate::git::init_project(&dir, &roots).await
}

#[tauri::command]
pub async fn git_stage(
    app: AppHandle,
    locks: State<'_, WriteLocks>,
    project: String,
    paths: Vec<String>,
) -> AppResult<()> {
    let repo = trusted_repo(&app, &project)?;
    let _lock = locks.lock(&repo)?;
    write::stage(&repo, &paths).await
}

#[tauri::command]
pub async fn git_unstage(
    app: AppHandle,
    locks: State<'_, WriteLocks>,
    project: String,
    paths: Vec<String>,
) -> AppResult<()> {
    let repo = trusted_repo(&app, &project)?;
    let _lock = locks.lock(&repo)?;
    write::unstage(&repo, &paths).await
}

/// Returns the short hash of the new commit.
#[tauri::command]
pub async fn git_commit(
    app: AppHandle,
    locks: State<'_, WriteLocks>,
    project: String,
    subject: String,
    body: String,
) -> AppResult<String> {
    let repo = trusted_repo(&app, &project)?;
    let _lock = locks.lock(&repo)?;
    write::commit(&repo, &subject, &body).await
}

/// Asks in a native dialog, which the webview can't answer. Returns whether the repository
/// is trusted now. Async, so the dialog doesn't block the main thread.
#[tauri::command]
pub async fn git_trust(
    app: AppHandle,
    trusted: State<'_, TrustedRepos>,
    project: String,
) -> AppResult<bool> {
    let dir = repo_dir(&app, &project)?;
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
