//! Notices changes in the project that is open (SPEC-phase-2.md §8). It only says that
//! something changed: reading the changes is left to the commands that check everything.
//!
//! Build folders and files ignored by git don't count. Neither does most of `.git`, which
//! changes with every object that git writes.

use crate::error::{AppError, AppResult, ErrorCode};
use crate::scanner::SkipDirs;
use crate::security::paths::is_git_name;
use notify::{Event, EventKind, RecursiveMode, Watcher};
use std::collections::HashSet;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

/// Wait until it has been quiet for this long…
const QUIET: Duration = Duration::from_millis(500);
/// …but not longer than this, for example during a long download.
const MAX_WAIT: Duration = Duration::from_secs(5);
/// Between two reports.
const PAUSE: Duration = Duration::from_secs(2);
/// With more changed files at once, git isn't asked which of them it ignores.
const MAX_PATHS: usize = 1_000;
const IGNORED_TIMEOUT: Duration = Duration::from_secs(10);

/// Files and folders in `.git` that say something about the repository.
const GIT_STATE: &[&str] = &[
    "HEAD",
    "index",
    "refs",
    "packed-refs",
    "config",
    "info",
    "MERGE_HEAD",
    "CHERRY_PICK_HEAD",
    "REVERT_HEAD",
    "rebase-merge",
    "rebase-apply",
];

#[derive(Debug, Clone, PartialEq, Eq)]
enum Change {
    /// Relative to the project, with `/`. Git may ignore it.
    File(String),
    /// Always counts: the state of the repository, or events were lost.
    Certain,
}

/// Stops when dropped.
struct Watch {
    project: String,
    stopped: Arc<AtomicBool>,
    _watcher: notify::RecommendedWatcher,
}

impl Drop for Watch {
    fn drop(&mut self) {
        self.stopped.store(true, Ordering::SeqCst);
    }
}

/// At most one project is watched.
#[derive(Default)]
pub struct Watching(Mutex<Option<Watch>>);

impl Watching {
    fn set(&self, watch: Option<Watch>) {
        let mut current = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        *current = watch;
    }

    /// Watches `dir` instead of the last one. It must be canonical and allowed. `project` is
    /// its name for [`Watching::stop`].
    pub fn start(
        &self,
        project: String,
        dir: &Path,
        skip: SkipDirs,
        report: impl Fn() + Send + 'static,
    ) -> AppResult<()> {
        self.set(None);
        self.set(Some(watch(project, dir, skip, report)?));
        Ok(())
    }

    /// Does nothing if another project is watched by now.
    pub fn stop(&self, project: &str) {
        let mut current = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        if current.as_ref().is_some_and(|w| w.project == project) {
            *current = None;
        }
    }

    pub fn stop_all(&self) {
        self.set(None);
    }
}

fn watch(
    project: String,
    dir: &Path,
    skip: SkipDirs,
    report: impl Fn() + Send + 'static,
) -> AppResult<Watch> {
    let failed = |error: &dyn std::fmt::Display| {
        AppError::new(ErrorCode::Io, "Couldn't watch this project for changes.")
            .with_detail(error.to_string())
    };
    let (sender, receiver) = mpsc::channel();
    let base = dir.to_path_buf();
    let mut watcher = notify::recommended_watcher(move |event: notify::Result<Event>| {
        for change in changes_in(&event, &base, &skip) {
            // It can only fail while stopping.
            let _ = sender.send(change);
        }
    })
    .map_err(|error| failed(&error))?;
    watcher
        .watch(dir, RecursiveMode::Recursive)
        .map_err(|error| failed(&error))?;

    let stopped = Arc::new(AtomicBool::new(false));
    let is_stopped = Arc::clone(&stopped);
    let dir = dir.to_path_buf();
    // Ends when the watcher, and with it the sender, is dropped.
    std::thread::Builder::new()
        .name("watch".into())
        .spawn(move || {
            while let Some(batch) = next_batch(&receiver) {
                if counts(&dir, &batch) && !is_stopped.load(Ordering::SeqCst) {
                    report();
                    std::thread::sleep(PAUSE);
                }
            }
        })
        .map_err(|error| failed(&error))?;
    Ok(Watch {
        project,
        stopped,
        _watcher: watcher,
    })
}

fn changes_in(event: &notify::Result<Event>, base: &Path, skip: &SkipDirs) -> Vec<Change> {
    let Ok(event) = event else {
        return vec![Change::Certain]; // such as too many events at once
    };
    if event.need_rescan() {
        return vec![Change::Certain];
    }
    if matches!(event.kind, EventKind::Access(_)) {
        return Vec::new(); // only read, for example by DevLab itself
    }
    let exists_changed = matches!(
        event.kind,
        EventKind::Create(_)
            | EventKind::Remove(_)
            | EventKind::Modify(notify::event::ModifyKind::Name(_))
    );
    event
        .paths
        .iter()
        .filter_map(|path| change_at(path, base, skip, exists_changed))
        .collect()
}

/// None if it doesn't matter. `exists_changed`: it was created, deleted or renamed.
fn change_at(path: &Path, base: &Path, skip: &SkipDirs, exists_changed: bool) -> Option<Change> {
    let Ok(relative) = path.strip_prefix(base) else {
        // Another spelling of the folder. When in doubt, it counts.
        return Some(Change::Certain);
    };
    let names: Vec<String> = relative
        .components()
        .filter_map(|part| match part {
            Component::Normal(name) => Some(name.to_string_lossy().into_owned()),
            _ => None,
        })
        .collect();
    let Some(first) = names.first() else {
        // The project folder. It changes with everything directly in it.
        return exists_changed.then_some(Change::Certain);
    };
    if is_git_name(first) {
        let Some(second) = names.get(1) else {
            return exists_changed.then_some(Change::Certain);
        };
        let is_lock = names.last().is_some_and(|name| name.ends_with(".lock"));
        let is_state = GIT_STATE.contains(&second.as_str());
        return (is_state && !is_lock).then_some(Change::Certain);
    }
    if names.iter().any(|name| skip.lists(name)) {
        return None;
    }
    Some(Change::File(names.join("/")))
}

/// Waits for changes, and then until it's quiet. None when the watcher has stopped.
fn next_batch(receiver: &Receiver<Change>) -> Option<Vec<Change>> {
    let mut batch: HashSet<String> = HashSet::new();
    let mut certain = false;
    let mut add = |change| match change {
        Change::Certain => certain = true,
        Change::File(path) => {
            if batch.len() <= MAX_PATHS {
                batch.insert(path);
            }
        }
    };
    add(receiver.recv().ok()?);
    let start = Instant::now();
    while start.elapsed() < MAX_WAIT {
        match receiver.recv_timeout(QUIET) {
            Ok(change) => add(change),
            Err(RecvTimeoutError::Timeout) => break,
            Err(RecvTimeoutError::Disconnected) => return None,
        }
    }
    if certain || batch.len() > MAX_PATHS {
        return Some(vec![Change::Certain]);
    }
    Some(batch.into_iter().map(Change::File).collect())
}

/// Whether anything in the batch isn't ignored by git. If git can't say, it counts.
fn counts(dir: &Path, batch: &[Change]) -> bool {
    let mut paths = Vec::new();
    for change in batch {
        match change {
            Change::Certain => return true,
            Change::File(path) => paths.push(path.clone()),
        }
    }
    if !has_git(dir) {
        return !paths.is_empty();
    }
    let ignored = crate::git::ignored(dir, &paths, IGNORED_TIMEOUT);
    match tauri::async_runtime::block_on(ignored) {
        Ok(ignored) => paths.iter().any(|path| !ignored.contains(path)),
        Err(_) => true,
    }
}

fn has_git(dir: &Path) -> bool {
    PathBuf::from(dir).join(".git").exists()
}

#[cfg(test)]
#[path = "watch_tests.rs"]
mod tests;
