//! Remotes and branches (SPEC-phase-2.md §5). Reading them needs no trust. Everything else
//! does: see `crate::git::sync`.

use super::git_changes::{repo_dir, trusted_repo};
use crate::error::AppResult;
use crate::git::process::Progress;
use crate::git::refs::{self, Refs};
use crate::git::sync::{self, Pulled};
use crate::git::write::WriteLocks;
use crate::security::roots::RootsStore;
use crate::security::trusted::TrustedRepos;
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

pub const PROGRESS_EVENT: &str = "git://progress";

#[derive(Debug, Clone, Serialize)]
struct ProgressEvent {
    /// As the webview sent it.
    project: String,
    step: String,
    percent: u8,
}

fn reporter(app: AppHandle, project: String) -> impl FnMut(Progress) + Send {
    move |Progress { step, percent }| {
        let event = ProgressEvent {
            project: project.clone(),
            step,
            percent,
        };
        if let Err(error) = app.emit(PROGRESS_EVENT, event) {
            eprintln!("failed to emit git progress: {error}");
        }
    }
}

#[tauri::command]
pub async fn git_refs(roots: State<'_, RootsStore>, project: String) -> AppResult<Refs> {
    let refs = refs::read(&repo_dir(&project, &roots)?).await?;
    Ok(refs.for_webview())
}

#[tauri::command]
pub async fn git_fetch(
    app: AppHandle,
    roots: State<'_, RootsStore>,
    trusted: State<'_, TrustedRepos>,
    locks: State<'_, WriteLocks>,
    project: String,
) -> AppResult<()> {
    let repo = trusted_repo(&project, &roots, &trusted)?;
    let lock = locks.lock(&repo)?;
    sync::fetch(&repo, lock.cancelled(), &mut reporter(app, project)).await
}

/// `branch` is the current one, as the user saw it.
#[tauri::command]
pub async fn git_pull(
    app: AppHandle,
    roots: State<'_, RootsStore>,
    trusted: State<'_, TrustedRepos>,
    locks: State<'_, WriteLocks>,
    project: String,
    branch: String,
) -> AppResult<Pulled> {
    let repo = trusted_repo(&project, &roots, &trusted)?;
    let lock = locks.lock(&repo)?;
    let mut report = reporter(app, project);
    sync::pull(&repo, &branch, lock.cancelled(), &mut report).await
}

/// `first` is whether the user confirmed the first push of `branch`.
#[tauri::command]
pub async fn git_push(
    app: AppHandle,
    roots: State<'_, RootsStore>,
    trusted: State<'_, TrustedRepos>,
    locks: State<'_, WriteLocks>,
    project: String,
    branch: String,
    first: bool,
) -> AppResult<()> {
    let repo = trusted_repo(&project, &roots, &trusted)?;
    let lock = locks.lock(&repo)?;
    let mut report = reporter(app, project);
    sync::push(&repo, &branch, first, lock.cancelled(), &mut report).await
}

/// Stops a running fetch, pull or push. Other actions go on. Returns false if nothing runs.
#[tauri::command]
pub fn git_cancel(
    roots: State<'_, RootsStore>,
    locks: State<'_, WriteLocks>,
    project: String,
) -> AppResult<bool> {
    Ok(locks.cancel(&repo_dir(&project, &roots)?))
}

/// `reference` is a full name from `git_refs`. `confirmed` is whether the user saw the
/// uncommitted changes.
#[tauri::command]
pub async fn git_switch(
    roots: State<'_, RootsStore>,
    trusted: State<'_, TrustedRepos>,
    locks: State<'_, WriteLocks>,
    project: String,
    reference: String,
    confirmed: bool,
) -> AppResult<()> {
    let repo = trusted_repo(&project, &roots, &trusted)?;
    let _lock = locks.lock(&repo)?;
    sync::switch(&repo, &reference, confirmed).await
}

/// Creates a branch from the current commit and switches to it.
#[tauri::command]
pub async fn git_branch_create(
    roots: State<'_, RootsStore>,
    trusted: State<'_, TrustedRepos>,
    locks: State<'_, WriteLocks>,
    project: String,
    name: String,
) -> AppResult<()> {
    let repo = trusted_repo(&project, &roots, &trusted)?;
    let _lock = locks.lock(&repo)?;
    sync::create(&repo, &name).await
}
