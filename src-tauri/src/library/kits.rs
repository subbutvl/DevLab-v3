//! Kits in the library: `kits/<slug>.json` (SPEC-phase-3.md §6). `src/core/kits/kit.ts`
//! checks their contents. Applying one is in `crate::apply`.

use super::{check_history_path, check_json, check_slug, read_json};
use crate::error::{AppError, AppResult, ErrorCode};
use crate::file_edits::{self, Saved};
use crate::files::{self, in_project};
use crate::git::{changes, history};
use crate::scanner::read_entries;
use serde::Serialize;
use std::collections::HashSet;
use std::fs;
use std::path::Path;

const FOLDER: &str = "kits";
const MAX_KITS: usize = 500;
/// As many as a kit can have files.
const MAX_SOURCES: usize = 200;

/// A kit as it's on the disk.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct RawKit {
    pub slug: String,
    /// None if it can't be read.
    pub json: Option<String>,
    /// To save it.
    pub version: Option<String>,
}

#[derive(Debug, Default, PartialEq, Eq, Serialize)]
pub struct Kits {
    pub kits: Vec<RawKit>,
    /// There are more than 500.
    pub incomplete: bool,
}

fn path_of(slug: &str) -> AppResult<String> {
    check_slug(slug)?;
    Ok(format!("{FOLDER}/{slug}.json"))
}

/// Lists the kits. Never follows links, and leaves out names that can't be a kit.
pub fn read(folder: &Path) -> AppResult<Kits> {
    let mut found = Kits::default();
    let Ok(dir) = files::existing(folder, FOLDER) else {
        return Ok(found); // there are none, or it's a link
    };
    let entries =
        read_entries(&dir).map_err(|error| AppError::io("Couldn't read the kits.", &error))?;
    for entry in entries.iter().filter(|entry| entry.is_file) {
        let Some(slug) = entry.name.strip_suffix(".json") else {
            continue;
        };
        let Ok(path) = path_of(slug) else {
            continue;
        };
        if found.kits.len() == MAX_KITS {
            found.incomplete = true;
            break;
        }
        let (json, version) = read_json(folder, &path).ok().unzip();
        found.kits.push(RawKit {
            slug: slug.to_string(),
            json,
            version,
        });
    }
    Ok(found)
}

/// Saves a kit that is at `expected`. With None, it creates a new one and never overwrites.
pub fn save(folder: &Path, slug: &str, json: &str, expected: Option<&str>) -> AppResult<Saved> {
    let path = path_of(slug)?;
    check_json(json)?;
    if expected.is_some() {
        return file_edits::save_text(folder, &path, json, expected);
    }
    fs::create_dir_all(in_project(folder, FOLDER)?)
        .map_err(|error| AppError::io("Couldn't create the kit.", &error))?;
    let target = in_project(folder, &path)?;
    file_edits::create_file(&target, json.as_bytes()).map_err(|error| match error.code {
        ErrorCode::Conflict => AppError::new(
            ErrorCode::Conflict,
            "There is already a kit with this name.",
        ),
        _ => error,
    })?;
    let version = file_edits::version_of(json.as_bytes());
    file_edits::save_text(folder, &path, json, Some(&version))
}

/// Moves a kit to the Recycle Bin or Trash. Never deletes it for good.
pub fn trash(folder: &Path, slug: &str) -> AppResult<()> {
    file_edits::trash(folder, &path_of(slug)?, &[])
}

/// The last commit that changed each file. None if the file isn't exactly as committed.
/// Nothing from the repository runs.
pub async fn sources(folder: &Path, paths: &[String]) -> AppResult<Vec<Option<String>>> {
    if paths.len() > MAX_SOURCES {
        return Err(AppError::invalid_input("These are too many files."));
    }
    paths.iter().try_for_each(|path| check_history_path(path))?;
    let found = changes::read(folder).await?;
    if found.total > found.changes.len() {
        return Ok(vec![None; paths.len()]); // some changes aren't in the list
    }
    let changed: HashSet<&str> = found
        .changes
        .iter()
        .flat_map(|change| [Some(change.path.as_str()), change.original.as_deref()])
        .flatten()
        .collect();
    let mut commits = Vec::with_capacity(paths.len());
    for path in paths {
        commits.push(if changed.contains(path.as_str()) {
            None
        } else {
            history::last_of_file(folder, path).await?
        });
    }
    Ok(commits)
}

#[cfg(test)]
#[path = "kits_tests.rs"]
mod tests;
