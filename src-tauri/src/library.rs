//! The AI context library (ADR-0009). Its folder is chosen in a native dialog and checked
//! again for every command. Its contents can come from anyone, so every path goes through
//! [`files::in_project`]: never through links, and never in `.git`.

pub mod kits;

use crate::error::{AppError, AppResult, ErrorCode};
use crate::file_edits::{self, check_name, Saved};
use crate::files::{self, in_project, Content, OpenedFile, MAX_TEXT_BYTES};
use crate::scanner::read_entries;
use crate::security::{json_file, paths};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

/// The same list as in `src/core/context/patterns.ts`.
const TYPES: &[&str] = &[
    "rules",
    "spec-template",
    "design-system",
    "prompt",
    "agent",
    "mcp-config",
    "other",
];
const FILE_VERSION: u32 = 1;
const LIBRARY_FILE: &str = "library.json";
const ITEM_FILE: &str = "item.json";
const MAX_JSON_BYTES: usize = 64 * 1024;
const MAX_ITEMS: usize = 2_000;
/// In each item.
const MAX_FILES: usize = 100;
/// Folders in an item.
const MAX_DEPTH: usize = 6;
const MAX_SLUG: usize = 60;
/// Keeps line endings the same on every computer.
const GIT_ATTRIBUTES: &str = "* text=auto eol=lf\n";

#[derive(Debug, Default, Serialize, Deserialize)]
struct StoredFile {
    version: u32,
    folder: Option<PathBuf>,
}

/// `library.json` in the library itself.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Info {
    version: u32,
    pub name: String,
    #[serde(default)]
    pub description: String,
}

/// Where the library is. Thread-safe, backed by a JSON file in the app data folder.
pub struct LibraryStore {
    file: PathBuf,
    folder: Mutex<Option<PathBuf>>,
}

impl LibraryStore {
    pub fn load(file: PathBuf) -> Self {
        let folder = json_file::load::<StoredFile>(&file).folder;
        Self {
            file,
            folder: Mutex::new(folder),
        }
    }

    fn lock(&self) -> MutexGuard<'_, Option<PathBuf>> {
        self.folder.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// The saved folder. Check it with [`Self::folder`] before using it.
    pub fn saved(&self) -> Option<PathBuf> {
        self.lock().clone()
    }

    /// Only call this with a folder from the native dialog, or with None.
    pub fn set(&self, folder: Option<PathBuf>) -> AppResult<()> {
        let mut current = self.lock();
        let body = StoredFile {
            version: FILE_VERSION,
            folder,
        };
        json_file::save(&self.file, &body)?;
        *current = body.folder;
        Ok(())
    }

    /// The library's folder, if it's still a library in an allowed place.
    pub fn folder(&self, forbidden: &[PathBuf]) -> AppResult<PathBuf> {
        let saved = self
            .saved()
            .ok_or_else(|| AppError::not_found("Set up the library first."))?;
        let folder = check_place(&saved, forbidden)?;
        if !same(&folder, &saved) {
            return Err(AppError::not_allowed(
                "The library's folder now leads somewhere else.",
            ));
        }
        read_info(&folder)?;
        Ok(folder)
    }

    /// A scan root can't be in the library or contain it. `root` is canonical.
    pub fn check_root(&self, root: &Path) -> AppResult<()> {
        match self.saved() {
            Some(library) if overlap(&library, root) => Err(AppError::invalid_input(
                "This folder is in your library, or contains it. Choose another one.",
            )),
            _ => Ok(()),
        }
    }
}

fn same(a: &Path, b: &Path) -> bool {
    paths::is_within(a, b) && paths::is_within(b, a)
}

fn overlap(a: &Path, b: &Path) -> bool {
    paths::is_within(a, b) || paths::is_within(b, a)
}

/// Returns the canonical folder. `forbidden` are the scan roots and DevLab's own data.
fn check_place(folder: &Path, forbidden: &[PathBuf]) -> AppResult<PathBuf> {
    let folder = paths::resolve(folder)?;
    let detail = folder.display().to_string();
    if !folder.exists() {
        return Err(AppError::not_found("The library's folder is gone.").with_detail(detail));
    }
    if !folder.is_dir() || paths::is_filesystem_root(&folder) {
        return Err(
            AppError::invalid_input("Choose a folder, not a file or a whole drive.")
                .with_detail(detail),
        );
    }
    if forbidden.iter().any(|other| overlap(&folder, other)) {
        return Err(AppError::invalid_input(
            "The library can't be in a scan root or contain one. Choose a folder somewhere else, for example in Documents.",
        )
        .with_detail(detail));
    }
    Ok(folder)
}

/// Checks the folder for a new library: it must be empty, and not in a repository.
pub fn check_new(folder: &Path, forbidden: &[PathBuf]) -> AppResult<PathBuf> {
    let folder = check_place(folder, forbidden)?;
    let entries = fs::read_dir(&folder)
        .map_err(|error| AppError::io("Couldn't open this folder.", &error))?;
    for entry in entries {
        let entry = entry.map_err(|error| AppError::io("Couldn't open this folder.", &error))?;
        // The Finder adds this file by itself.
        if entry.file_name() != ".DS_Store" {
            return Err(AppError::invalid_input(
                "Choose an empty folder for a new library.",
            ));
        }
    }
    let in_repository = folder
        .ancestors()
        .any(|parent| fs::symlink_metadata(parent.join(".git")).is_ok());
    if in_repository {
        return Err(AppError::invalid_input(
            "This folder is in a git repository. Choose one outside of it.",
        ));
    }
    Ok(folder)
}

/// Writes the library's own files, after `git init`. `library.json` comes last: without it,
/// the folder isn't a library.
pub fn write_new(folder: &Path) -> AppResult<()> {
    let name = folder
        .file_name()
        .map_or_else(String::new, |name| name.to_string_lossy().into_owned());
    let info = Info {
        version: FILE_VERSION,
        name: if name.trim().is_empty() {
            "Library".to_string()
        } else {
            name
        },
        description: String::new(),
    };
    let json = serde_json::to_string_pretty(&info).map_err(|error| {
        AppError::new(ErrorCode::Io, "Couldn't create the library.").with_detail(error.to_string())
    })?;
    file_edits::create_file(
        &in_project(folder, ".gitattributes")?,
        GIT_ATTRIBUTES.as_bytes(),
    )?;
    file_edits::create_file(
        &in_project(folder, LIBRARY_FILE)?,
        format!("{json}\n").as_bytes(),
    )
}

/// Checks the folder of an existing library.
pub fn check_existing(folder: &Path, forbidden: &[PathBuf]) -> AppResult<PathBuf> {
    let folder = check_place(folder, forbidden)?;
    read_info(&folder)?;
    Ok(folder)
}

/// Only for a real repository of its own: not a link, and not a file that points elsewhere.
pub fn read_info(folder: &Path) -> AppResult<Info> {
    let not_library =
        || AppError::invalid_input("This folder isn't a DevLab library.").with_detail(LIBRARY_FILE);
    let is_repository =
        fs::symlink_metadata(folder.join(".git")).is_ok_and(|metadata| metadata.is_dir());
    if !is_repository {
        return Err(AppError::invalid_input(
            "This folder isn't a git repository, so it can't be a library.",
        ));
    }
    let text = read_json(folder, LIBRARY_FILE)
        .map_err(|_| not_library())?
        .0;
    let info: Info = serde_json::from_str(&text).map_err(|_| not_library())?;
    if info.version != FILE_VERSION {
        return Err(AppError::invalid_input(
            "This library was made by another version of DevLab.",
        ));
    }
    Ok(info)
}

/// The text and version of a small JSON file.
fn read_json(folder: &Path, relative: &str) -> AppResult<(String, String)> {
    match files::open(folder, relative)?.content {
        Content::Text { text, version, .. } if text.len() <= MAX_JSON_BYTES => Ok((text, version)),
        _ => Err(AppError::invalid_input("This file isn't valid.").with_detail(relative)),
    }
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemFile {
    /// Relative to the item, with `/`.
    pub path: String,
    pub size_bytes: u64,
}

/// An item as it's on the disk. `src/core/library/item.ts` checks its details.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RawItem {
    #[serde(rename = "type")]
    pub kind: String,
    pub slug: String,
    /// `item.json`, or None if it's missing or can't be read.
    pub json: Option<String>,
    /// To save `item.json`.
    pub version: Option<String>,
    /// At most 100, without `item.json`.
    pub files: Vec<ItemFile>,
}

#[derive(Debug, Default, PartialEq, Eq, Serialize)]
pub struct Items {
    pub items: Vec<RawItem>,
    /// There are more than 2,000.
    pub incomplete: bool,
}

/// Lists the items. Never follows links, and leaves out names that can't be an item.
pub fn read_items(folder: &Path) -> AppResult<Items> {
    let mut found = Items::default();
    for kind in TYPES {
        let Ok(dir) = files::existing(folder, &format!("items/{kind}")) else {
            continue; // there are none, or it's a link
        };
        let entries =
            read_entries(&dir).map_err(|error| AppError::io("Couldn't read the items.", &error))?;
        for entry in entries {
            if !entry.is_dir || check_slug(&entry.name).is_err() {
                continue;
            }
            if found.items.len() == MAX_ITEMS {
                found.incomplete = true;
                return Ok(found);
            }
            let json = read_json(folder, &format!("items/{kind}/{}/{ITEM_FILE}", entry.name)).ok();
            let mut item_files = Vec::new();
            list_files(&entry.path, "", 0, &mut item_files);
            let (json, version) = json.unzip();
            found.items.push(RawItem {
                kind: (*kind).to_string(),
                slug: entry.name,
                json,
                version,
                files: item_files,
            });
        }
    }
    Ok(found)
}

fn list_files(dir: &Path, prefix: &str, depth: usize, found: &mut Vec<ItemFile>) {
    let Ok(entries) = read_entries(dir) else {
        return; // permission denied etc.
    };
    for entry in entries {
        if found.len() == MAX_FILES {
            return;
        }
        if paths::is_git_name(&entry.name) {
            continue;
        }
        let path = format!("{prefix}{}", entry.name);
        if entry.is_dir && depth < MAX_DEPTH {
            list_files(&entry.path, &format!("{path}/"), depth + 1, found);
        } else if entry.is_file && !is_item_file(&path) {
            let size_bytes = fs::symlink_metadata(&entry.path).map_or(0, |m| m.len());
            found.push(ItemFile { path, size_bytes });
        }
    }
}

/// Names ignore case on Windows and macOS.
fn is_item_file(name: &str) -> bool {
    name.eq_ignore_ascii_case(ITEM_FILE)
}

fn check_type(kind: &str) -> AppResult<()> {
    if TYPES.contains(&kind) {
        Ok(())
    } else {
        Err(AppError::invalid_input("Unknown item type.").with_detail(kind))
    }
}

/// Lower-case letters, digits and dashes, so it works in paths everywhere. The same rules
/// as in `src/core/library/item.ts`.
fn check_slug(slug: &str) -> AppResult<()> {
    let valid = slug.len() <= MAX_SLUG
        && slug.starts_with(|c: char| c.is_ascii_lowercase() || c.is_ascii_digit())
        && slug
            .bytes()
            .all(|b| matches!(b, b'a'..=b'z' | b'0'..=b'9' | b'-'));
    if !valid {
        return Err(AppError::invalid_input("This name can't be used.").with_detail(slug));
    }
    check_name(slug) // names that Windows reserves, such as "con"
}

/// Text and settings, but nothing that runs, and no `.env` files (ADR-0009 §4).
fn is_library_type(name: &str) -> bool {
    let name = name.to_lowercase();
    let extension = name.rsplit_once('.').map(|(_, extension)| extension);
    matches!(name.as_str(), ".cursorrules" | ".windsurfrules")
        || (!name.starts_with(".env")
            && matches!(
                extension,
                Some("md" | "markdown" | "mdc" | "txt" | "json" | "yaml" | "yml" | "toml")
            ))
}

fn check_type_of(name: &str) -> AppResult<()> {
    if is_library_type(name) {
        Ok(())
    } else {
        Err(AppError::invalid_input(
            "The library only takes text and settings files, such as .md and .json. Scripts and .env files can't be added.",
        )
        .with_detail(name))
    }
}

fn check_text(text: &str) -> AppResult<()> {
    if text.contains(['\0', '\r']) {
        return Err(AppError::invalid_input("This text can't be saved."));
    }
    if text.len() as u64 > MAX_TEXT_BYTES {
        return Err(AppError::invalid_input(
            "The library takes files up to 1 MB.",
        ));
    }
    Ok(())
}

fn check_json(text: &str) -> AppResult<()> {
    let valid = text.len() <= MAX_JSON_BYTES
        && !text.contains('\r')
        && serde_json::from_str::<serde_json::Map<String, serde_json::Value>>(text).is_ok();
    if valid {
        Ok(())
    } else {
        Err(AppError::invalid_input("The item's details aren't valid."))
    }
}

/// `items/<type>/<slug>/<file>`. Returns the part in the item.
fn check_item_path(path: &str) -> AppResult<&str> {
    let invalid = || AppError::invalid_input("This isn't a file of an item.").with_detail(path);
    let rest = path.strip_prefix("items/").ok_or_else(invalid)?;
    let mut parts = rest.splitn(3, '/');
    let (Some(kind), Some(slug), Some(file)) = (parts.next(), parts.next(), parts.next()) else {
        return Err(invalid());
    };
    check_type(kind)?;
    check_slug(slug)?;
    files::check_relative(file)?;
    Ok(file)
}

pub fn open(folder: &Path, path: &str) -> AppResult<OpenedFile> {
    check_item_path(path)?;
    files::open(folder, path)
}

/// Checks a path for git, where the file may be gone.
pub fn check_history_path(path: &str) -> AppResult<()> {
    check_item_path(path).map(|_| ())
}

/// Saves a file that exists. Fails with CONFLICT if it isn't at `expected` any more.
pub fn save(folder: &Path, path: &str, text: &str, expected: &str) -> AppResult<Saved> {
    let file = check_item_path(path)?;
    check_text(text)?;
    if is_item_file(file) {
        check_json(text)?;
    } else {
        check_type_of(file.rsplit('/').next().unwrap_or_default())?;
    }
    file_edits::save_text(folder, path, text, Some(expected))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewItem {
    #[serde(rename = "type")]
    pub kind: String,
    pub slug: String,
    /// The content of `item.json`.
    pub json: String,
    pub file_name: String,
    pub text: String,
}

/// Adds an item, completely or not at all. Fails with CONFLICT if the name is taken.
pub fn add(folder: &Path, item: &NewItem) -> AppResult<()> {
    check_type(&item.kind)?;
    check_slug(&item.slug)?;
    check_json(&item.json)?;
    check_name(&item.file_name)?;
    check_type_of(&item.file_name)?;
    check_text(&item.text)?;
    if is_item_file(&item.file_name) {
        return Err(AppError::invalid_input(
            "DevLab uses this file name itself.",
        ));
    }

    let parent = in_project(folder, &format!("items/{}", item.kind))?;
    fs::create_dir_all(&parent)
        .map_err(|error| AppError::io("Couldn't create the item.", &error))?;
    let target = in_project(folder, &format!("items/{}/{}", item.kind, item.slug))?;
    let taken = || {
        AppError::new(
            ErrorCode::Conflict,
            "There is already an item of this type with this name.",
        )
    };
    if fs::symlink_metadata(&target).is_ok() {
        return Err(taken());
    }

    // Hidden, so it's never listed as an item.
    let temp = parent.join(format!(".devlab-{}", uuid::Uuid::new_v4()));
    let details = temp.join(ITEM_FILE);
    let content = temp.join(&item.file_name);
    let written = fs::create_dir(&temp)
        .map_err(|error| AppError::io("Couldn't create the item.", &error))
        .and_then(|()| file_edits::create_file(&content, item.text.as_bytes()))
        .and_then(|()| file_edits::create_file(&details, item.json.as_bytes()))
        .and_then(|()| {
            fs::rename(&temp, &target).map_err(|error| {
                if fs::symlink_metadata(&target).is_ok() {
                    taken()
                } else {
                    AppError::io("Couldn't create the item.", &error)
                }
            })
        });
    if written.is_err() {
        // Only ever our own temporary files. The folder stays if anything else is in it.
        let _ = fs::remove_file(&content);
        let _ = fs::remove_file(&details);
        let _ = fs::remove_dir(&temp);
    }
    written
}

/// Moves an item to the Recycle Bin or Trash. Never deletes it for good.
pub fn trash(folder: &Path, kind: &str, slug: &str) -> AppResult<()> {
    check_type(kind)?;
    check_slug(slug)?;
    file_edits::trash(folder, &format!("items/{kind}/{slug}"), &[])
}

#[cfg(test)]
#[path = "library_tests.rs"]
mod tests;
