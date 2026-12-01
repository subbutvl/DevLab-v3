//! Writes the files of a kit into a project (SPEC-phase-3.md §6, ADR-0010). Kits can come
//! from anyone, so this decides where they may write, whatever the webview sends.

use crate::error::{AppError, AppResult, ErrorCode};
use crate::file_edits::{check_name, create_file, save_text, version_of, Saved};
use crate::files::{in_project, MAX_TEXT_BYTES};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{ErrorKind, Read};
use std::path::Path;

const MAX_FILES: usize = 200;
const MAX_PATH_CHARS: usize = 300;
const MAX_PARTS: usize = 10;
const MANIFEST_FOLDER: &str = ".devlab";
pub const MANIFEST: &str = ".devlab/kit.json";
const MAX_MANIFEST_BYTES: usize = 256 * 1024;

/// MCP settings start programs, so these are the only settings files outside of
/// [`SPECS`]. The preview warns about them.
const MCP_FILES: &[&str] = &[".mcp.json", ".cursor/mcp.json", ".vscode/mcp.json"];
const SPECS: &str = "docs/specs/";

#[derive(Debug, Deserialize)]
pub struct FileWrite {
    /// Relative to the project, with `/`.
    pub path: String,
    /// Uses `\n`. A file that exists keeps its own line endings and BOM.
    pub text: String,
    /// The version that the user saw, or None if there was no file. It's never overwritten
    /// without one.
    pub expected: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct Failed {
    pub path: String,
    pub error: AppError,
}

#[derive(Debug, Serialize)]
pub struct Applied {
    /// In the order they were sent.
    pub written: Vec<String>,
    /// The file that couldn't be written. The ones after it weren't tried.
    pub failed: Option<Failed>,
}

fn conflict(message: &str, path: &str) -> AppError {
    AppError::new(ErrorCode::Conflict, message).with_detail(path)
}

/// Where a kit may write. `core/kits/targets.ts` has the same rules, to show problems
/// earlier. Other settings and text files can make tools run programs: `package.json`,
/// `.vscode/tasks.json`, `.claude/settings.json`, `requirements.txt` and many more.
pub fn check_target(path: &str) -> AppResult<()> {
    let refuse = |message: &str| Err(AppError::invalid_input(message).with_detail(path));
    if path.chars().count() > MAX_PATH_CHARS || path.split('/').count() > MAX_PARTS {
        return refuse("This path is too long.");
    }
    if path.contains("{{") || path.contains("}}") {
        return refuse("Paths can't contain placeholders.");
    }
    for part in path.split('/') {
        check_name(part).map_err(|error| error.with_detail(path))?;
    }
    let lower = path.to_lowercase();
    if lower.split('/').next() == Some(MANIFEST_FOLDER) {
        return refuse("DevLab uses the .devlab folder itself.");
    }
    let name = lower.rsplit('/').next().unwrap_or_default();
    let extension = name.rsplit_once('.').map(|(_, extension)| extension);
    let allowed = match extension {
        Some("md" | "markdown" | "mdc") => true,
        Some("json" | "yaml" | "yml" | "toml" | "txt") => {
            lower.starts_with(SPECS) || MCP_FILES.contains(&lower.as_str())
        }
        _ => matches!(name, ".cursorrules" | ".windsurfrules"),
    };
    if allowed {
        Ok(())
    } else {
        refuse(
            "Kits can only write Markdown, AI rules and MCP settings, and other text or settings files in docs/specs.",
        )
    }
}

fn check_text(text: &str) -> AppResult<()> {
    if text.contains(['\0', '\r']) {
        return Err(AppError::invalid_input("This text can't be saved."));
    }
    if text.len() as u64 > MAX_TEXT_BYTES {
        return Err(AppError::invalid_input("Kits take files up to 1 MB."));
    }
    Ok(())
}

/// Checks everything that doesn't depend on the disk.
fn check_request(files: &[FileWrite]) -> AppResult<()> {
    if files.is_empty() || files.len() > MAX_FILES {
        return Err(AppError::invalid_input("Choose which files to write."));
    }
    // Windows and macOS usually ignore case.
    let mut seen = HashSet::new();
    for file in files {
        check_target(&file.path)?;
        check_text(&file.text).map_err(|error| error.with_detail(&file.path))?;
        if !seen.insert(file.path.to_lowercase()) {
            return Err(
                AppError::invalid_input("Two files have the same path.").with_detail(&file.path)
            );
        }
    }
    for path in &seen {
        let mut parent = path.as_str();
        while let Some((folder, _)) = parent.rsplit_once('/') {
            if seen.contains(folder) {
                return Err(
                    AppError::invalid_input("A file can't also be a folder.").with_detail(folder)
                );
            }
            parent = folder;
        }
    }
    Ok(())
}

/// Whether the file is still as the user saw it, and can be written. Changes nothing.
fn check_state(project: &Path, file: &FileWrite) -> AppResult<()> {
    let refuse = |message: &str| AppError::invalid_input(message).with_detail(&file.path);
    let path = in_project(project, &file.path)?;
    let metadata = match fs::symlink_metadata(&path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == ErrorKind::NotFound => {
            if file.expected.is_some() {
                return Err(conflict("This file was moved or deleted.", &file.path));
            }
            return check_parents(project, &file.path);
        }
        // On macOS, this is also what a file in the place of a folder gives.
        Err(error) => return Err(AppError::io("Couldn't check this file.", &error)),
    };
    let Some(expected) = &file.expected else {
        return Err(conflict("There is a file here now.", &file.path));
    };
    if !metadata.is_file() {
        return Err(refuse("This isn't a regular file."));
    }
    if metadata.permissions().readonly() {
        return Err(refuse("This file is read-only."));
    }
    let mut current = Vec::new();
    File::open(&path)
        .and_then(|found| found.take(MAX_TEXT_BYTES + 1).read_to_end(&mut current))
        .map_err(|error| AppError::io("Couldn't read this file.", &error))?;
    if *expected != version_of(&current) {
        return Err(conflict(
            "This file was changed by another program.",
            &file.path,
        ));
    }
    Ok(())
}

/// Each folder that the file would be in, from the project down.
fn parents(path: &str) -> impl Iterator<Item = &str> {
    path.match_indices('/').map(|(end, _)| &path[..end])
}

fn check_parents(project: &Path, path: &str) -> AppResult<()> {
    for folder in parents(path) {
        match fs::symlink_metadata(in_project(project, folder)?) {
            Ok(metadata) if metadata.is_dir() => {}
            Ok(_) => {
                return Err(AppError::invalid_input("This isn't a folder.").with_detail(folder))
            }
            Err(error) if error.kind() == ErrorKind::NotFound => return Ok(()),
            Err(error) => return Err(AppError::io("Couldn't check this folder.", &error)),
        }
    }
    Ok(())
}

/// Creates the missing folders one by one, and checks each for links first.
fn create_parents(project: &Path, path: &str) -> AppResult<()> {
    for folder in parents(path) {
        let dir = in_project(project, folder)?;
        match fs::create_dir(&dir) {
            Ok(()) => {}
            Err(_) if dir.is_dir() => {}
            Err(error) => return Err(AppError::io("Couldn't create a folder.", &error)),
        }
    }
    Ok(())
}

fn write(project: &Path, file: &FileWrite) -> AppResult<()> {
    if file.expected.is_some() {
        // Compares the version again.
        return save_text(project, &file.path, &file.text, file.expected.as_deref()).map(|_| ());
    }
    create_parents(project, &file.path)?;
    create_file(&in_project(project, &file.path)?, file.text.as_bytes())
}

/// Checks all files first: if one isn't as the user saw it, nothing is written. Each one is
/// checked again right before it's written. Only call this after the user confirmed the
/// list.
pub fn apply(project: &Path, files: &[FileWrite]) -> AppResult<Applied> {
    check_request(files)?;
    for file in files {
        check_state(project, file)?;
    }
    Ok(write_all(files, |file| write(project, file)))
}

/// Stops at the first file that fails.
fn write_all(files: &[FileWrite], write: impl Fn(&FileWrite) -> AppResult<()>) -> Applied {
    let mut applied = Applied {
        written: Vec::new(),
        failed: None,
    };
    for file in files {
        if let Err(error) = write(file) {
            applied.failed = Some(Failed {
                path: file.path.clone(),
                error,
            });
            break;
        }
        applied.written.push(file.path.clone());
    }
    applied
}

/// Saves `.devlab/kit.json`. With None, it must not exist yet.
pub fn save_manifest(project: &Path, text: &str, expected: Option<&str>) -> AppResult<Saved> {
    let valid = text.len() <= MAX_MANIFEST_BYTES
        && !text.contains(['\0', '\r'])
        && serde_json::from_str::<serde_json::Map<String, serde_json::Value>>(text).is_ok();
    if !valid {
        return Err(AppError::invalid_input("The kit file isn't valid.").with_detail(MANIFEST));
    }
    let file = FileWrite {
        path: MANIFEST.to_string(),
        text: text.to_string(),
        expected: expected.map(str::to_string),
    };
    check_state(project, &file)?;
    if expected.is_none() {
        create_parents(project, MANIFEST)?;
        create_file(&in_project(project, MANIFEST)?, text.as_bytes())?;
        // Now it's there, so this only describes it.
        return save_text(project, MANIFEST, text, Some(&version_of(text.as_bytes())));
    }
    save_text(project, MANIFEST, text, expected)
}

#[cfg(test)]
#[path = "apply_tests.rs"]
mod tests;
