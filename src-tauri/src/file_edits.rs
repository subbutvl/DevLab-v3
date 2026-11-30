//! Changes to a project's files (SPEC-phase-2.md §1 and §3). Every path goes through
//! [`in_project`], so nothing here can reach `.git`, a link or another folder.

use crate::error::{AppError, AppResult, ErrorCode};
use crate::files::{existing, in_project, MAX_TEXT_BYTES};
use crate::security::paths::{is_git_name, is_within};
use crate::trash::move_to_trash;
use serde::{Deserialize, Serialize};
use std::fs::{self, File, OpenOptions};
use std::hash::{DefaultHasher, Hash, Hasher};
use std::io::{ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

const BOM: &[u8] = &[0xEF, 0xBB, 0xBF];
const MAX_NAME_CHARS: usize = 120;
/// Entries counted before a folder is deleted.
const MAX_COUNTED: usize = 10_000;

/// Why DevLab shows a text file but doesn't edit it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Locked {
    /// Not one of the types DevLab edits.
    Type,
    /// The editor would change all of them to one kind.
    MixedLineEndings,
    ReadOnly,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum LineEndings {
    Lf,
    CrLf,
    Mixed,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Saved {
    pub version: String,
    pub size_bytes: u64,
    pub modified_ms: Option<u64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NewKind {
    File,
    Folder,
}

/// What is in a file or folder, for the confirmation before it's deleted.
#[derive(Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Contents {
    pub files: usize,
    pub folders: usize,
    /// There is more than was counted.
    pub more: bool,
    /// It contains a git repository of its own.
    pub repository: bool,
}

/// Tells whether a file changed. It isn't for security: whoever can change the file doesn't
/// need to fool DevLab.
pub fn version_of(bytes: &[u8]) -> String {
    let mut hasher = DefaultHasher::new();
    bytes.hash(&mut hasher);
    format!("{:016x}-{}", hasher.finish(), bytes.len())
}

/// Text and settings files. Nothing that runs by itself when it's opened.
fn is_editable_type(name: &str) -> bool {
    let name = name.to_lowercase();
    let extension = name.rsplit_once('.').map(|(_, extension)| extension);
    name == ".env"
        || name.starts_with(".env.")
        || matches!(
            extension,
            Some("md" | "markdown" | "json" | "yaml" | "yml" | "toml" | "txt")
        )
}

fn line_endings(bytes: &[u8]) -> LineEndings {
    let mut lf = false;
    let mut crlf = false;
    let mut previous = 0;
    let mut bytes = bytes.iter().copied().peekable();
    while let Some(byte) = bytes.next() {
        match byte {
            b'\n' if previous == b'\r' => crlf = true,
            b'\n' => lf = true,
            // On its own, the editor would turn it into a line break.
            b'\r' if bytes.peek() != Some(&b'\n') => return LineEndings::Mixed,
            _ => {}
        }
        previous = byte;
    }
    match (lf, crlf) {
        (true, true) => LineEndings::Mixed,
        (false, true) => LineEndings::CrLf,
        _ => LineEndings::Lf,
    }
}

/// None if the text file can be edited. `bytes` is its whole content.
pub fn locked(path: &Path, bytes: &[u8], metadata: &fs::Metadata) -> Option<Locked> {
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    if !is_editable_type(&name) {
        Some(Locked::Type)
    } else if line_endings(bytes) == LineEndings::Mixed {
        Some(Locked::MixedLineEndings)
    } else if metadata.permissions().readonly() {
        Some(Locked::ReadOnly)
    } else {
        None
    }
}

fn conflict(message: &str) -> AppError {
    AppError::new(ErrorCode::Conflict, message)
}

/// Saves a text file. `text` uses `\n`; the file keeps its own line endings and BOM.
///
/// With `expected` (from `files_open` or the last save), it fails with CONFLICT if the file
/// changed or is gone. `None` overwrites: only after the user confirmed that.
pub fn save(project: &Path, file: &str, text: &str, expected: Option<&str>) -> AppResult<Saved> {
    let name = file.rsplit('/').next().unwrap_or_default();
    if !is_editable_type(name) {
        return Err(
            AppError::invalid_input("DevLab doesn't edit this type of file.").with_detail(file),
        );
    }
    save_text(project, file, text, expected)
}

/// Like [`save`], but for any type of file: the caller has to check it.
pub fn save_text(
    project: &Path,
    file: &str,
    text: &str,
    expected: Option<&str>,
) -> AppResult<Saved> {
    let path = in_project(project, file)?;
    if file.is_empty() {
        return Err(AppError::invalid_input("This isn't a regular file."));
    }
    if text.contains(['\0', '\r']) {
        return Err(AppError::invalid_input("This text can't be saved."));
    }
    let too_large = || AppError::invalid_input("DevLab edits files up to 1 MB.");

    let metadata = match fs::metadata(&path) {
        Ok(metadata) if metadata.is_file() => metadata,
        Ok(_) => return Err(AppError::invalid_input("This isn't a regular file.")),
        Err(error) if error.kind() == ErrorKind::NotFound => {
            if expected.is_some() {
                return Err(conflict("This file was moved or deleted."));
            }
            if text.len() as u64 > MAX_TEXT_BYTES {
                return Err(too_large());
            }
            create_file(&path, text.as_bytes())?;
            return describe(&path, text.as_bytes());
        }
        Err(error) => return Err(AppError::io("Couldn't save the file.", &error)),
    };
    if metadata.permissions().readonly() {
        return Err(AppError::invalid_input("This file is read-only."));
    }

    let mut current = Vec::new();
    File::open(&path)
        .and_then(|file| file.take(MAX_TEXT_BYTES + 1).read_to_end(&mut current))
        .map_err(|error| AppError::io("Couldn't read the file.", &error))?;
    if expected.is_some_and(|expected| expected != version_of(&current)) {
        return Err(conflict("This file was changed by another program."));
    }

    let mut bytes = Vec::with_capacity(text.len() + BOM.len());
    if current.starts_with(BOM) {
        bytes.extend_from_slice(BOM);
    }
    if line_endings(&current) == LineEndings::CrLf {
        bytes.extend_from_slice(text.replace('\n', "\r\n").as_bytes());
    } else {
        bytes.extend_from_slice(text.as_bytes());
    }
    if bytes.len() as u64 > MAX_TEXT_BYTES {
        return Err(too_large());
    }
    replace(&path, &bytes, &metadata)?;
    describe(&path, &bytes)
}

fn describe(path: &Path, bytes: &[u8]) -> AppResult<Saved> {
    let metadata = fs::metadata(path)
        .map_err(|error| AppError::io("Saved, but couldn't check the file.", &error))?;
    Ok(Saved {
        version: version_of(bytes),
        size_bytes: metadata.len(),
        modified_ms: metadata
            .modified()
            .ok()
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .and_then(|time| u64::try_from(time.as_millis()).ok()),
    })
}

/// Writes a temporary file next to the original, then puts it in its place. If anything
/// fails, the original stays as it was.
fn replace(path: &Path, bytes: &[u8], metadata: &fs::Metadata) -> AppResult<()> {
    let temp = path.with_file_name(format!(".devlab-{}.tmp", uuid::Uuid::new_v4()));
    let written = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temp)
        .and_then(|mut file| {
            // Before the content: an `.env` file must never be readable by more people.
            fs::set_permissions(&temp, metadata.permissions())?;
            file.write_all(bytes)?;
            file.sync_all()
        })
        .and_then(|()| fs::rename(&temp, path));
    written.map_err(|error| {
        let _ = fs::remove_file(&temp); // only ever our own temporary file
        AppError::io(
            "Couldn't save the file. It may be open in another program.",
            &error,
        )
    })
}

/// Never overwrites. `path` must come from [`in_project`].
pub fn create_file(path: &Path, bytes: &[u8]) -> AppResult<()> {
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true) // never overwrites
        .open(path)
        .map_err(|error| cannot_create(path, &error))?;
    file.write_all(bytes)
        .map_err(|error| AppError::io("Couldn't write the file.", &error))
}

fn name_taken() -> AppError {
    conflict("There is already a file or folder with this name.")
}

/// If a folder has the name of a new file, Windows says "access denied", not "exists".
fn cannot_create(path: &Path, error: &std::io::Error) -> AppError {
    if error.kind() == ErrorKind::AlreadyExists || fs::symlink_metadata(path).is_ok() {
        name_taken()
    } else {
        AppError::io("Couldn't create it.", error)
    }
}

/// Accepts names that work on both Windows and macOS. `core/files/names.ts` has the same
/// rules, to show problems while typing.
pub fn check_name(name: &str) -> AppResult<()> {
    let refuse = |message: &str| Err(AppError::invalid_input(message));
    if name.is_empty() || name == "." || name == ".." {
        return refuse("Enter a name.");
    }
    if name.chars().count() > MAX_NAME_CHARS {
        return refuse("Use at most 120 characters.");
    }
    if name.contains(['<', '>', ':', '"', '/', '\\', '|', '?', '*'])
        || name.chars().any(char::is_control)
    {
        return refuse("Names can't contain < > : \" / \\ | ? *");
    }
    if name.ends_with(['.', ' ']) || name.starts_with(' ') {
        return refuse("Names can't start with a space, or end with a space or a dot.");
    }
    let base = name.split('.').next().unwrap_or_default().trim_end();
    if is_reserved(&base.to_uppercase()) {
        return refuse("Windows doesn't allow this name.");
    }
    if is_git_name(name) {
        return refuse("DevLab doesn't change git's own files.");
    }
    Ok(())
}

/// Devices on Windows, whatever the extension: `NUL.txt` is the same as `NUL`.
fn is_reserved(base: &str) -> bool {
    if matches!(base, "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$") {
        return true;
    }
    let number = base
        .strip_prefix("COM")
        .or_else(|| base.strip_prefix("LPT"));
    number.is_some_and(|number| {
        let mut chars = number.chars();
        matches!(
            (chars.next(), chars.next()),
            (Some('0'..='9' | '¹' | '²' | '³'), None)
        )
    })
}

/// Creates an empty file, or a folder. Returns its path in the project.
pub fn create(project: &Path, folder: &str, name: &str, kind: NewKind) -> AppResult<String> {
    check_name(name)?;
    if !existing(project, folder)?.is_dir() {
        return Err(AppError::invalid_input("This isn't a folder.").with_detail(folder));
    }
    let relative = join(folder, name);
    let path = in_project(project, &relative)?;
    match kind {
        NewKind::File => create_file(&path, b"")?,
        NewKind::Folder => fs::create_dir(&path).map_err(|error| cannot_create(&path, &error))?,
    }
    Ok(relative)
}

/// Gives a file or folder another name in the same folder. Returns its new path in the
/// project. Never overwrites: a name that another program takes in the same instant is the
/// only exception, because not every file system can check and rename in one step.
pub fn rename(project: &Path, from: &str, name: &str, roots: &[PathBuf]) -> AppResult<String> {
    check_name(name)?;
    let source = changeable(project, from, roots)?;
    let folder = from.rsplit_once('/').map_or("", |(folder, _)| folder);
    let old_name = from.rsplit('/').next().unwrap_or_default();
    let relative = join(folder, name);
    if name == old_name {
        return Ok(relative);
    }
    let target = source.with_file_name(name);
    // Changing only the case finds the file itself where the file system ignores case.
    let only_case = name.to_lowercase() == old_name.to_lowercase()
        && dunce::canonicalize(&target).is_ok_and(|found| found == source);
    // Not `exists`: it follows links, so it would miss one that leads nowhere.
    if !only_case && fs::symlink_metadata(&target).is_ok() {
        return Err(name_taken());
    }
    in_project(project, &relative)?;
    fs::rename(&source, &target).map_err(|error| {
        AppError::io(
            "Couldn't rename it. It may be open in another program.",
            &error,
        )
    })?;
    Ok(relative)
}

/// Moves a file or folder to the Recycle Bin or Trash. Never deletes anything for good.
pub fn trash(project: &Path, relative: &str, roots: &[PathBuf]) -> AppResult<()> {
    move_to_trash(&changeable(project, relative, roots)?)
}

/// Counts what is in a file or folder. Doesn't follow links.
pub fn contents(project: &Path, relative: &str) -> AppResult<Contents> {
    let start = existing(project, relative)?;
    let mut found = Contents::default();
    if !start.is_dir() {
        found.files = 1;
        return Ok(found);
    }
    let mut pending = vec![start];
    while let Some(dir) = pending.pop() {
        let Ok(items) = fs::read_dir(&dir) else {
            found.more = true; // can't be read, so it can't be counted
            continue;
        };
        for item in items.flatten() {
            if is_git_name(&item.file_name().to_string_lossy()) {
                found.repository = true;
            }
            if found.files + found.folders >= MAX_COUNTED {
                found.more = true;
                return Ok(found);
            }
            if item.file_type().is_ok_and(|kind| kind.is_dir()) {
                found.folders += 1;
                pending.push(item.path());
            } else {
                found.files += 1;
            }
        }
    }
    Ok(found)
}

fn join(folder: &str, name: &str) -> String {
    if folder.is_empty() {
        name.to_string()
    } else {
        format!("{folder}/{name}")
    }
}

/// An existing file or folder that may be renamed or deleted. Not the project itself, and
/// nothing that is or contains a scan root.
fn changeable(project: &Path, relative: &str, roots: &[PathBuf]) -> AppResult<PathBuf> {
    let path = existing(project, relative)?;
    if relative.is_empty() || is_within(project, &path) {
        return Err(AppError::not_allowed(
            "The project's own folder can't be changed here.",
        ));
    }
    if roots.iter().any(|root| is_within(root, &path)) {
        return Err(AppError::not_allowed(
            "This folder is or contains a scan root, so it can't be changed here.",
        ));
    }
    Ok(path)
}

#[cfg(test)]
#[path = "file_edits_tests.rs"]
mod tests;
