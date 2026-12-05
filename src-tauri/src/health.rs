//! Disk sizes of projects and their build folders (SPEC-phase-7.md §4). Nothing here
//! changes a file. Links, also junctions on Windows, are counted as small files and never
//! followed, so a walk can't leave the project (§1.2).

use crate::error::{AppError, AppResult};
use crate::security::paths;
use serde::Serialize;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

/// A walk stops after this many entries in one project.
pub const MAX_ENTRIES: u64 = 2_000_000;
/// Progress after this many entries.
const PROGRESS_EVERY: u64 = 5_000;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtifactSize {
    /// Relative to the project, with `/`, as the webview sent it.
    pub path: String,
    pub bytes: u64,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Measurement {
    pub total_bytes: u64,
    pub files: u64,
    /// The build folders that exist. One that doesn't is left out.
    pub artifacts: Vec<ArtifactSize>,
    /// Folders or files that couldn't be read. Their size is missing.
    pub unreadable: u64,
    /// Links and junctions, counted but not followed.
    pub links: u64,
    /// Stopped because of [`MAX_ENTRIES`].
    pub truncated: bool,
    pub cancelled: bool,
}

/// What a walk has left to do. The limit is set again for each project; cancelling and
/// progress are shared by all projects of one request.
pub struct Budget<'a> {
    pub entries_left: u64,
    pub cancel: &'a AtomicBool,
    /// Called with the entries counted so far in this request.
    pub progress: &'a mut dyn FnMut(u64),
    counted: u64,
}

impl<'a> Budget<'a> {
    pub fn new(cancel: &'a AtomicBool, progress: &'a mut dyn FnMut(u64)) -> Self {
        Self {
            entries_left: MAX_ENTRIES,
            cancel,
            progress,
            counted: 0,
        }
    }
}

/// Whether this entry is a link: a symbolic link, or on Windows a junction, which Rust's
/// `is_symlink` also reports. Other reparse points, such as OneDrive's placeholders, are
/// files or folders like any other, so they're measured.
pub(crate) fn is_link(metadata: &fs::Metadata) -> bool {
    metadata.file_type().is_symlink()
}

/// A relative path with plain names only, such as `node_modules` or `src-tauri/target`.
fn plain_relative(path: &str) -> Option<PathBuf> {
    let relative = Path::new(path);
    let plain = !path.is_empty()
        && relative
            .components()
            .all(|part| matches!(part, Component::Normal(_)));
    plain.then(|| relative.to_path_buf())
}

/// Measures `project`, which `paths::ensure_allowed` already resolved, and its build
/// folders. Each build folder has to be a plain relative path to a real folder inside the
/// project, not a link. Otherwise the whole request is refused.
pub fn measure(
    project: &Path,
    artifacts: &[String],
    budget: &mut Budget,
) -> AppResult<Measurement> {
    let metadata = fs::symlink_metadata(project)
        .map_err(|error| AppError::io("Couldn't read the project's folder.", &error))?;
    // `symlink_metadata` never says that a link is a folder, so this also refuses links.
    if !metadata.is_dir() {
        return Err(AppError::invalid_input("This project isn't a folder.")
            .with_detail(project.display().to_string()));
    }
    let mut folders = Vec::new();
    for artifact in artifacts {
        if let Some(path) = build_folder(project, artifact)? {
            folders.push((artifact.clone(), path));
        }
    }
    Ok(walk(project, &folders, budget))
}

/// Checks a build folder from the webview: a plain relative path to a real folder inside
/// `project`, which must be canonical, with no link on the way. None if it doesn't exist.
pub fn build_folder(project: &Path, artifact: &str) -> AppResult<Option<PathBuf>> {
    let refused = || {
        AppError::invalid_input("This build folder isn't inside its project.")
            .with_detail(artifact.to_string())
    };
    let relative = plain_relative(artifact).ok_or_else(refused)?;
    let path = project.join(&relative);
    match fs::symlink_metadata(&path) {
        // Gone since the scan: it simply takes no space.
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(AppError::io("Couldn't read a build folder.", &error)),
        // `symlink_metadata` never says that a link is a folder, so this also refuses links.
        Ok(found) if !found.is_dir() => return Err(refused()),
        Ok(_) => {}
    }
    // Also no link on the way to it.
    if !paths::is_within(&paths::resolve(&path)?, project) {
        return Err(refused());
    }
    Ok(Some(path))
}

/// Measures one folder that [`build_folder`] returned. Nothing is changed.
pub fn measure_folder(folder: &Path, budget: &mut Budget) -> Measurement {
    walk(folder, &[], budget)
}

/// Walks `start` without following links. `folders` are build folders inside it, each
/// measured on its own too.
fn walk(start: &Path, folders: &[(String, PathBuf)], budget: &mut Budget) -> Measurement {
    let mut result = Measurement::default();
    let mut sizes = vec![0_u64; folders.len()];
    // A lookup, because a monorepo can have hundreds of build folders.
    let index: std::collections::HashMap<&Path, usize> = folders
        .iter()
        .enumerate()
        // Reversed, so the first of two equal paths counts, as before.
        .rev()
        .map(|(i, (_, path))| (path.as_path(), i))
        .collect();
    // Each entry with the build folder that it's in, if any.
    let mut stack: Vec<(PathBuf, Option<usize>)> = vec![(start.to_path_buf(), None)];
    while let Some((dir, inside)) = stack.pop() {
        let entries = match fs::read_dir(&dir) {
            Ok(entries) => entries,
            Err(_) => {
                result.unreadable += 1;
                continue;
            }
        };
        for entry in entries {
            if budget.cancel.load(Ordering::Relaxed) {
                result.cancelled = true;
                return finish(result, folders, sizes);
            }
            if budget.entries_left == 0 {
                result.truncated = true;
                return finish(result, folders, sizes);
            }
            budget.entries_left -= 1;
            budget.counted += 1;
            if budget.counted.is_multiple_of(PROGRESS_EVERY) {
                (budget.progress)(budget.counted);
            }
            let Ok(entry) = entry else {
                result.unreadable += 1;
                continue;
            };
            let path = entry.path();
            // `symlink_metadata`, so a link is never followed.
            let Ok(metadata) = fs::symlink_metadata(&path) else {
                result.unreadable += 1;
                continue;
            };
            let folder = inside.or_else(|| index.get(path.as_path()).copied());
            if is_link(&metadata) {
                result.links += 1;
                add(&mut result, &mut sizes, folder, metadata.len());
            } else if metadata.is_dir() {
                stack.push((path, folder));
            } else {
                result.files += 1;
                add(&mut result, &mut sizes, folder, metadata.len());
            }
        }
    }
    finish(result, folders, sizes)
}

fn add(result: &mut Measurement, sizes: &mut [u64], folder: Option<usize>, bytes: u64) {
    result.total_bytes = result.total_bytes.saturating_add(bytes);
    if let Some(size) = folder.and_then(|index| sizes.get_mut(index)) {
        *size = size.saturating_add(bytes);
    }
}

fn finish(mut result: Measurement, folders: &[(String, PathBuf)], sizes: Vec<u64>) -> Measurement {
    result.artifacts = folders
        .iter()
        .zip(sizes)
        .map(|((path, _), bytes)| ArtifactSize {
            path: path.clone(),
            bytes,
        })
        .collect();
    result
}

#[cfg(test)]
#[path = "health_tests.rs"]
pub(crate) mod tests;
