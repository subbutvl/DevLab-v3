//! A project's files (SPEC-phase-2.md §2). Paths come from the webview as a project folder
//! plus a relative path, and go through [`in_project`].

use crate::error::{AppError, AppResult};
use crate::file_edits::{self, Locked};
use crate::git;
use crate::security::paths::{is_git_name, is_within, resolve};
use base64::Engine;
use serde::Serialize;
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::{Duration, UNIX_EPOCH};

/// Entries listed per folder.
pub const MAX_ENTRIES: usize = 2_000;
pub const MAX_TEXT_BYTES: u64 = 1024 * 1024;
pub const MAX_IMAGE_BYTES: u64 = 10 * 1024 * 1024;
const IGNORE_TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum EntryKind {
    /// First, so that sorting puts folders on top.
    Folder,
    File,
    /// Listed, but never followed.
    Link,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Entry {
    pub name: String,
    pub kind: EntryKind,
    /// Ignored by git.
    pub ignored: bool,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Listing {
    pub entries: Vec<Entry>,
    /// More than the number of entries if the folder has too many to list.
    pub total: usize,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Content {
    Folder,
    Text {
        text: String,
        /// Changes with the file. Needed to save it.
        version: String,
        /// Why it can't be edited, or null.
        locked: Option<Locked>,
    },
    Image {
        mime: &'static str,
        /// Base64.
        data: String,
    },
    /// Not text, or not UTF-8.
    Binary,
    TooLarge,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedFile {
    pub content: Content,
    pub size_bytes: u64,
    /// Milliseconds since the Unix epoch.
    pub modified_ms: Option<u64>,
}

/// Turns a `/`-separated path inside `project` (canonical and allowed) into an absolute
/// path. `""` is the project itself. Refuses `..`, everything in `.git`, and links: what
/// DevLab shows must be what is really there.
pub fn in_project(project: &Path, relative: &str) -> AppResult<PathBuf> {
    let mut path = project.to_path_buf();
    if !relative.is_empty() {
        for part in relative.split('/') {
            check_part(part).map_err(|error| error.with_detail(relative))?;
            path.push(part);
        }
    }
    let resolved = resolve(&path)?;
    // Both ways means equal, ignoring case where the file system does.
    if is_within(&resolved, &path) && is_within(&path, &resolved) {
        Ok(resolved)
    } else {
        Err(AppError::not_allowed("DevLab doesn't follow links.").with_detail(relative))
    }
}

/// Checks a `/`-separated path like [`in_project`], without looking at the disk: for git,
/// where a path can be deleted or a link.
pub fn check_relative(relative: &str) -> AppResult<()> {
    relative
        .split('/')
        .try_for_each(check_part)
        .map_err(|error| error.with_detail(relative))
}

fn check_part(part: &str) -> AppResult<()> {
    if is_git_name(part) {
        return Err(AppError::not_allowed(
            "DevLab doesn't open git's own files.",
        ));
    }
    // On Windows, `\` separates folders, and `:` starts a drive or an alternate stream.
    let separators: &[char] = if cfg!(windows) { &['\\', ':'] } else { &[] };
    if matches!(part, "" | "." | "..") || part.contains('\0') || part.contains(separators) {
        return Err(AppError::invalid_input(
            "This isn't a valid path in the project.",
        ));
    }
    Ok(())
}

/// Lists a folder in a project: folders first, then by name. `.git` is left out, and so are
/// names that aren't valid Unicode.
pub fn read_folder(project: &Path, folder: &str) -> AppResult<Listing> {
    let dir = in_project(project, folder)?;
    let items =
        fs::read_dir(&dir).map_err(|error| AppError::io("Couldn't open this folder.", &error))?;
    let mut entries: Vec<Entry> = items
        .filter_map(|item| {
            let item = item.ok()?;
            let name = item.file_name().into_string().ok()?;
            let file_type = item.file_type().ok()?; // doesn't follow links
            let kind = if file_type.is_symlink() {
                EntryKind::Link
            } else if file_type.is_dir() {
                EntryKind::Folder
            } else if file_type.is_file() {
                EntryKind::File
            } else {
                return None; // pipes, sockets…
            };
            (!is_git_name(&name)).then_some(Entry {
                name,
                kind,
                ignored: false,
            })
        })
        .collect();
    let total = entries.len();
    entries.sort_by_cached_key(|entry| (entry.kind, entry.name.to_lowercase()));
    entries.truncate(MAX_ENTRIES);
    Ok(Listing { entries, total })
}

/// Marks the entries that git ignores. If git can't say (no repository, a submodule, git
/// isn't installed), nothing is marked, so nothing is hidden by mistake.
pub async fn mark_ignored(project: &Path, folder: &str, listing: &mut Listing) {
    if listing.entries.is_empty() || !project.join(".git").exists() {
        return;
    }
    let paths: Vec<String> = listing
        .entries
        .iter()
        .map(|entry| {
            if folder.is_empty() {
                entry.name.clone()
            } else {
                format!("{folder}/{}", entry.name)
            }
        })
        .collect();
    if let Ok(ignored) = git::ignored(project, &paths, IGNORE_TIMEOUT).await {
        for (entry, path) in listing.entries.iter_mut().zip(&paths) {
            entry.ignored = ignored.contains(path);
        }
    }
}

/// Like [`in_project`], but the file or folder must exist.
pub fn existing(project: &Path, relative: &str) -> AppResult<PathBuf> {
    let path = in_project(project, relative)?;
    fs::metadata(&path).map_err(|error| AppError::io("Couldn't find this file.", &error))?;
    Ok(path)
}

/// Reads a file for the preview.
pub fn open(project: &Path, file: &str) -> AppResult<OpenedFile> {
    let path = in_project(project, file)?;
    let failed = |error: &std::io::Error| AppError::io("Couldn't open this file.", error);
    let metadata = fs::metadata(&path).map_err(|error| failed(&error))?;
    let content = if metadata.is_dir() {
        Content::Folder
    } else if metadata.is_file() {
        read_content(&path, &metadata).map_err(|error| failed(&error))?
    } else {
        // Reading a pipe could wait forever.
        return Err(AppError::invalid_input("This isn't a regular file."));
    };
    Ok(OpenedFile {
        content,
        size_bytes: metadata.len(),
        modified_ms: metadata
            .modified()
            .ok()
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .and_then(|time| u64::try_from(time.as_millis()).ok()),
    })
}

fn read_content(path: &Path, metadata: &fs::Metadata) -> std::io::Result<Content> {
    let extension = path
        .extension()
        .map(|extension| extension.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    let maybe_image = matches!(
        extension.as_str(),
        "png" | "jpg" | "jpeg" | "gif" | "webp" | "bmp" | "ico" | "svg"
    );
    let limit = if maybe_image {
        MAX_IMAGE_BYTES
    } else {
        MAX_TEXT_BYTES
    };
    if metadata.len() > limit {
        return Ok(Content::TooLarge);
    }
    let mut bytes = Vec::new();
    // The file may have grown in the meantime.
    File::open(path)?.take(limit + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > limit {
        return Ok(Content::TooLarge);
    }

    if maybe_image {
        if let Some(mime) = image_type(&bytes, &extension) {
            return Ok(Content::Image {
                mime,
                data: base64::engine::general_purpose::STANDARD.encode(&bytes),
            });
        }
    }
    if bytes.len() as u64 > MAX_TEXT_BYTES {
        return Ok(Content::TooLarge); // named like an image, but isn't one
    }
    if bytes.contains(&0) {
        return Ok(Content::Binary);
    }
    let version = file_edits::version_of(&bytes);
    let locked = file_edits::locked(path, &bytes, metadata);
    let bytes = bytes
        .strip_prefix(&[0xEF, 0xBB, 0xBF])
        .map(<[u8]>::to_vec)
        .unwrap_or(bytes);
    Ok(
        String::from_utf8(bytes).map_or(Content::Binary, |text| Content::Text {
            text,
            version,
            locked,
        }),
    )
}

/// The type of an image by its content. SVG is text, so its name counts as well.
fn image_type(bytes: &[u8], extension: &str) -> Option<&'static str> {
    if extension == "svg" {
        let start = &bytes[..bytes.len().min(4_096)];
        let start = String::from_utf8_lossy(start).to_lowercase();
        return start.contains("<svg").then_some("image/svg+xml");
    }
    let starts: [(&[u8], &'static str); 6] = [
        (b"\x89PNG\r\n\x1a\n", "image/png"),
        (b"\xFF\xD8\xFF", "image/jpeg"),
        (b"GIF87a", "image/gif"),
        (b"GIF89a", "image/gif"),
        (b"BM", "image/bmp"),
        (b"\x00\x00\x01\x00", "image/x-icon"),
    ];
    if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        return Some("image/webp");
    }
    starts
        .iter()
        .find(|(start, _)| bytes.starts_with(start))
        .map(|(_, mime)| *mime)
}

#[cfg(test)]
#[path = "files_tests.rs"]
mod tests;
