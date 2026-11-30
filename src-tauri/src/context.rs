//! Finds AI context files in one project (SPEC-phase-3.md §2). It only reads names, sizes
//! and dates. The patterns come from `src/core/context/patterns.ts`, so they are in one
//! place; this file checks them and decides what fits.

use crate::error::{AppError, AppResult};
use crate::scanner::{glob_match, mtime_ms, read_entries, SkipDirs};
use crate::security::paths::is_git_name;
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

const MAX_PATTERNS: usize = 64;
const MAX_PATTERN_PARTS: usize = 8;
const MAX_PART_CHARS: usize = 100;
/// Folders above a file.
const MAX_DEPTH: usize = 8;
const MAX_DIRS: usize = 5_000;
const MAX_FILES: usize = 500;
const MAX_TIME: Duration = Duration::from_secs(5);

/// `*` is any part of one name, and `**` is any number of folders. Names ignore case.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RawPattern {
    /// Relative to the project, with `/`.
    pub glob: String,
    /// Folders above the file, at most.
    pub max_depth: usize,
}

struct Pattern {
    parts: Vec<String>,
    max_depth: usize,
    /// How many parts at the start are plain names, such as 2 in `.claude/skills/**`.
    fixed: usize,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContextFile {
    /// Relative to the project, with `/`.
    pub path: String,
    /// The first pattern that fits, as an index into the request.
    pub pattern: usize,
    pub size_bytes: u64,
    pub modified_ms: Option<u64>,
}

#[derive(Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Found {
    pub files: Vec<ContextFile>,
    /// A limit was reached, so there can be more.
    pub incomplete: bool,
}

pub struct Patterns(Vec<Pattern>);

impl Patterns {
    pub fn new(raw: &[RawPattern]) -> AppResult<Self> {
        if raw.is_empty() || raw.len() > MAX_PATTERNS {
            return Err(AppError::invalid_input("Send between 1 and 64 patterns."));
        }
        raw.iter().map(parse).collect::<AppResult<_>>().map(Self)
    }
}

fn parse(raw: &RawPattern) -> AppResult<Pattern> {
    let parts: Vec<String> = raw.glob.split('/').map(str::to_string).collect();
    let valid_part = |part: &String| {
        !part.is_empty()
            && part.chars().count() <= MAX_PART_CHARS
            && part != "."
            && part != ".."
            && !part.contains(['\\', ':', '\0'])
            // `**` is only special when it's the whole part.
            && (part == "**" || !part.contains("**"))
            && !is_git_name(part)
    };
    let valid = parts.len() <= MAX_PATTERN_PARTS
        && parts.iter().all(valid_part)
        && raw.max_depth <= MAX_DEPTH;
    if !valid {
        return Err(
            AppError::invalid_input("Invalid pattern for AI files.").with_detail(raw.glob.clone())
        );
    }
    let fixed = parts.iter().take_while(|part| !part.contains('*')).count();
    Ok(Pattern {
        // The file name is never a folder.
        fixed: fixed.min(parts.len() - 1),
        parts,
        max_depth: raw.max_depth,
    })
}

impl Pattern {
    /// `names` are the folders above the file, and its name.
    fn fits_file(&self, names: &[String]) -> bool {
        names.len() <= self.max_depth + 1 && fits(&self.parts, names)
    }

    /// Whether a file that fits can be somewhere in this folder.
    fn can_be_in(&self, folders: &[String]) -> bool {
        folders.len() <= self.max_depth && starts(&self.parts, folders)
    }
}

/// Whether all names fit all parts. A `**` at the end needs at least the file name.
fn fits(parts: &[String], names: &[String]) -> bool {
    match (parts, names) {
        ([], []) => true,
        ([last], [_, ..]) if last == "**" => true,
        ([first, rest @ ..], _) if first == "**" => {
            (0..names.len()).any(|skipped| fits(rest, &names[skipped..]))
        }
        ([part, parts @ ..], [name, names @ ..]) => glob_match(part, name) && fits(parts, names),
        _ => false,
    }
}

/// Whether more names could follow these folders and fit.
fn starts(parts: &[String], folders: &[String]) -> bool {
    match (parts, folders) {
        ([], _) => false,
        (_, []) => true,
        ([first, ..], _) if first == "**" => true,
        // The last part is for the file.
        ([_], _) => false,
        ([part, parts @ ..], [folder, folders @ ..]) => {
            glob_match(part, folder) && starts(parts, folders)
        }
    }
}

/// Finds the files in `project`, which must be canonical and allowed. Never follows links or
/// enters `.git`. Files near the top come first, so the limits cut off the deepest ones.
pub fn find(project: &Path, patterns: &Patterns, skip: &SkipDirs) -> AppResult<Found> {
    let started = Instant::now();
    let mut found = Found::default();
    let mut dirs = 0;
    let mut queue: VecDeque<(PathBuf, Vec<String>)> =
        VecDeque::from([(project.to_path_buf(), Vec::new())]);

    while let Some((dir, folders)) = queue.pop_front() {
        dirs += 1;
        if dirs > MAX_DIRS || started.elapsed() > MAX_TIME {
            found.incomplete = true;
            break;
        }
        let entries = match read_entries(&dir) {
            Ok(entries) => entries,
            Err(error) if folders.is_empty() => {
                return Err(AppError::io("Couldn't read the project folder.", &error));
            }
            Err(_) => continue, // permission denied etc.
        };
        for entry in entries {
            if is_git_name(&entry.name) {
                continue; // a folder, or the file of a submodule
            }
            let mut names = folders.clone();
            names.push(entry.name);
            if entry.is_dir {
                let wanted = patterns
                    .0
                    .iter()
                    .any(|pattern| !skips(pattern, &names, skip) && pattern.can_be_in(&names));
                if wanted {
                    queue.push_back((entry.path, names));
                }
            } else if entry.is_file {
                let index = patterns.0.iter().position(|pattern| {
                    !skips(pattern, &names[..names.len() - 1], skip) && pattern.fits_file(&names)
                });
                let Some(index) = index else { continue };
                if found.files.len() == MAX_FILES {
                    found.incomplete = true;
                    return Ok(found);
                }
                let size_bytes = std::fs::symlink_metadata(&entry.path).map_or(0, |m| m.len());
                found.files.push(ContextFile {
                    path: names.join("/"),
                    pattern: index,
                    size_bytes,
                    modified_ms: mtime_ms(&entry.path),
                });
            }
        }
    }
    Ok(found)
}

/// Whether one of these folders is skipped for this pattern. The fixed folders aren't, and
/// neither is the first one in them: a skill can be called "build".
fn skips(pattern: &Pattern, folders: &[String], skip: &SkipDirs) -> bool {
    if pattern.fixed == 0 {
        return folders.iter().any(|name| skip.skips(name));
    }
    let below = folders.iter().skip(pattern.fixed + 1);
    below.into_iter().any(|name| skip.lists(name))
}

#[cfg(test)]
#[path = "context_tests.rs"]
mod tests;
