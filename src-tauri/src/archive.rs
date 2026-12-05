//! Archiving projects (ADR-0016, SPEC-phase-7.md §8): moving a project into the archive
//! folder, or zipping it there and moving the original to the trash. The archive folder is
//! inside a scan root, and every path is checked again right before it's used.

use crate::error::{AppError, AppResult, ErrorCode};
use crate::health::{self, is_link};
use crate::security::{json_file, paths};
use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::SystemTime;

/// Entries a project may have, as for measuring (SPEC-phase-7.md §4).
pub const MAX_ENTRIES: u64 = 2_000_000;
/// Names tried for the zip or folder: `name`, `name-2` … `name-999`.
const MAX_NAMES: u32 = 999;
/// Links listed in a refusal.
const MAX_LISTED: usize = 10;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    Move,
    Zip,
}

/// The archive folder, kept by Rust in `archive.json` (ADR-0016 §1).
pub struct ArchiveStore {
    file: PathBuf,
    folder: Mutex<Option<PathBuf>>,
}

#[derive(Default, Serialize, Deserialize)]
struct ArchiveFile {
    version: u32,
    folder: Option<PathBuf>,
}

impl ArchiveStore {
    pub fn load(file: PathBuf) -> Self {
        let folder = json_file::load::<ArchiveFile>(&file).folder;
        Self {
            file,
            folder: Mutex::new(folder),
        }
    }

    pub fn get(&self) -> AppResult<Option<PathBuf>> {
        Ok(self.lock()?.clone())
    }

    /// `folder` must have passed [`check_folder`].
    pub fn set(&self, folder: Option<PathBuf>) -> AppResult<()> {
        let mut current = self.lock()?;
        json_file::save(
            &self.file,
            &ArchiveFile {
                version: 1,
                folder: folder.clone(),
            },
        )?;
        *current = folder;
        Ok(())
    }

    fn lock(&self) -> AppResult<std::sync::MutexGuard<'_, Option<PathBuf>>> {
        self.folder
            .lock()
            .map_err(|_| AppError::new(ErrorCode::Io, "The archive folder isn't available."))
    }
}

/// The archive folder, canonical: a real folder inside a scan root, not the root itself.
pub fn check_folder(folder: &Path, roots: &[PathBuf]) -> AppResult<PathBuf> {
    let path = paths::resolve(folder)?;
    let detail = || path.display().to_string();
    if !roots.iter().any(|root| paths::is_within(&path, root)) {
        return Err(AppError::not_allowed(
            "Choose a folder inside one of your scan roots. You can add one in Settings.",
        )
        .with_detail(detail()));
    }
    if roots
        .iter()
        .any(|root| paths::is_within(root, &path) && paths::is_within(&path, root))
    {
        return Err(AppError::invalid_input(
            "Choose a folder inside a scan root, not the scan root itself.",
        )
        .with_detail(detail()));
    }
    if !fs::symlink_metadata(&path).is_ok_and(|m| m.is_dir()) {
        return Err(AppError::invalid_input("Choose a folder, not a file.").with_detail(detail()));
    }
    Ok(path)
}

/// What archiving a project would do. Nothing is changed to find out.
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    pub kind: Kind,
    /// The new folder or zip. It doesn't exist yet.
    pub destination: PathBuf,
    pub files: u64,
    pub bytes: u64,
    /// Build folders that aren't zipped, relative to the project with `/`.
    pub left_out: Vec<String>,
}

/// Files and folders to zip, relative to the project.
#[derive(Debug, Default)]
struct Listing {
    files: Vec<Entry>,
    /// Every folder, so empty ones are kept too.
    folders: Vec<String>,
    links: Vec<String>,
    bytes: u64,
}

#[derive(Debug)]
struct Entry {
    path: PathBuf,
    /// In the zip: relative, with `/`.
    name: String,
    size: u64,
    modified: Option<SystemTime>,
}

/// Works out what archiving would do. `project` must be canonical (`project_dir`), and
/// `archive` must have passed [`check_folder`]. `artifacts` are the project's build folders.
pub fn plan(
    project: &Path,
    archive: &Path,
    roots: &[PathBuf],
    kind: Kind,
    artifacts: &[String],
    include_build: bool,
    cancel: &AtomicBool,
) -> AppResult<Plan> {
    refuse_places(project, archive, roots)?;
    let name = project
        .file_name()
        .and_then(|name| name.to_str())
        .filter(|name| !name.is_empty())
        .ok_or_else(|| {
            AppError::invalid_input("This project's folder has no name DevLab can use.")
        })?;
    match kind {
        Kind::Move => {
            if !same_drive(project, archive)? {
                return Err(AppError::new(
                    ErrorCode::Conflict,
                    "The archive folder is on another drive, so the project can't be moved there. Zip it instead.",
                ));
            }
            let listing = list(project, &[], cancel)?;
            Ok(Plan {
                kind,
                destination: free_name(archive, name, "")?,
                files: listing.files.len() as u64,
                bytes: listing.bytes,
                left_out: Vec::new(),
            })
        }
        Kind::Zip => {
            let (left_out, folders) = if include_build {
                (Vec::new(), Vec::new())
            } else {
                build_folders(project, artifacts)?
            };
            let listing = list(project, &folders, cancel)?;
            refuse_links(&listing)?;
            Ok(Plan {
                kind,
                destination: free_name(archive, name, ".zip")?,
                files: listing.files.len() as u64,
                bytes: listing.bytes,
                left_out,
            })
        }
    }
}

fn refuse_places(project: &Path, archive: &Path, roots: &[PathBuf]) -> AppResult<()> {
    if roots.iter().any(|root| paths::is_within(root, project)) {
        return Err(AppError::invalid_input(
            "This project is a scan root or contains one, so it can't be archived.",
        ));
    }
    if paths::is_within(archive, project) {
        return Err(AppError::invalid_input(
            "The archive folder is inside this project. Choose another one.",
        ));
    }
    if paths::is_within(project, archive) {
        return Err(AppError::invalid_input(
            "This project is already in the archive folder.",
        ));
    }
    Ok(())
}

/// Whether a rename can move the project into the archive folder.
fn same_drive(project: &Path, archive: &Path) -> AppResult<bool> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let device = |path: &Path| {
            fs::metadata(path)
                .map(|m| m.dev())
                .map_err(|error| AppError::io("Couldn't read the folder.", &error))
        };
        Ok(device(project)? == device(archive)?)
    }
    #[cfg(not(unix))]
    {
        // The drive or network share. A folder mounted inside another drive isn't noticed
        // here, but then the rename fails and nothing moves.
        let prefix = |path: &Path| {
            path.components()
                .next()
                .map(|c| c.as_os_str().to_string_lossy().to_lowercase())
        };
        Ok(prefix(project) == prefix(archive))
    }
}

/// The existing build folders, relative and absolute. Gone ones are skipped.
fn build_folders(project: &Path, artifacts: &[String]) -> AppResult<(Vec<String>, Vec<PathBuf>)> {
    let mut names = Vec::new();
    let mut folders = Vec::new();
    for artifact in artifacts {
        if let Some(folder) = health::build_folder(project, artifact)? {
            names.push(artifact.replace('\\', "/"));
            folders.push(folder);
        }
    }
    Ok((names, folders))
}

/// Walks the project without following links, leaving out `skip`.
fn list(project: &Path, skip: &[PathBuf], cancel: &AtomicBool) -> AppResult<Listing> {
    let mut listing = Listing::default();
    let mut entries: u64 = 0;
    let mut stack = vec![project.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let read = fs::read_dir(&dir).map_err(|error| {
            AppError::io("Couldn't read a folder of the project.", &error)
                .with_detail(dir.display().to_string())
        })?;
        for entry in read {
            if cancel.load(Ordering::Relaxed) {
                return Err(AppError::new(
                    ErrorCode::Cancelled,
                    "Archiving was cancelled.",
                ));
            }
            entries += 1;
            if entries > MAX_ENTRIES {
                return Err(AppError::invalid_input(
                    "It has more than 2,000,000 files and folders, which is too many to archive.",
                ));
            }
            let entry =
                entry.map_err(|error| AppError::io("Couldn't read the project.", &error))?;
            let path = entry.path();
            if skip.iter().any(|folder| folder == &path) {
                continue;
            }
            let metadata = fs::symlink_metadata(&path).map_err(|error| {
                AppError::io("Couldn't read a file of the project.", &error)
                    .with_detail(path.display().to_string())
            })?;
            let name = zip_name(project, &path)?;
            if is_link(&metadata) {
                listing.links.push(name);
            } else if metadata.is_dir() {
                listing.folders.push(name);
                stack.push(path);
            } else if metadata.is_file() {
                listing.bytes = listing.bytes.saturating_add(metadata.len());
                listing.files.push(Entry {
                    path,
                    name,
                    size: metadata.len(),
                    modified: metadata.modified().ok(),
                });
            } else {
                // A device, socket or pipe: nothing a zip can hold.
                listing.links.push(name);
            }
        }
    }
    listing.files.sort_by(|a, b| a.name.cmp(&b.name));
    listing.folders.sort();
    Ok(listing)
}

fn zip_name(project: &Path, path: &Path) -> AppResult<String> {
    let relative = path.strip_prefix(project).map_err(|_| {
        AppError::invalid_input("A file isn't inside the project.")
            .with_detail(path.display().to_string())
    })?;
    let parts: Option<Vec<&str>> = relative
        .components()
        .map(|c| c.as_os_str().to_str())
        .collect();
    parts.map(|parts| parts.join("/")).ok_or_else(|| {
        AppError::invalid_input("A file name can't be written into a zip.")
            .with_detail(path.display().to_string())
    })
}

fn refuse_links(listing: &Listing) -> AppResult<()> {
    if listing.links.is_empty() {
        return Ok(());
    }
    let mut shown: Vec<&str> = listing
        .links
        .iter()
        .take(MAX_LISTED)
        .map(String::as_str)
        .collect();
    if listing.links.len() > MAX_LISTED {
        shown.push("…");
    }
    Err(AppError::new(
        ErrorCode::Conflict,
        "It has links, which a zip can't keep. Move them out of the project, or move the project instead of zipping it.",
    )
    .with_detail(shown.join("\n")))
}

/// `name<ext>`, or `name-2<ext>` and so on, that doesn't exist in `folder` yet.
fn free_name(folder: &Path, name: &str, ext: &str) -> AppResult<PathBuf> {
    for n in 1..=MAX_NAMES {
        let candidate = if n == 1 {
            folder.join(format!("{name}{ext}"))
        } else {
            folder.join(format!("{name}-{n}{ext}"))
        };
        match fs::symlink_metadata(&candidate) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(candidate),
            Err(error) => return Err(AppError::io("Couldn't read the archive folder.", &error)),
            Ok(_) => {}
        }
    }
    Err(AppError::new(
        ErrorCode::Conflict,
        "The archive folder has too many projects with this name.",
    ))
}

/// Renames the project to `destination`, which [`plan`] returned and must still be free.
pub fn move_project(project: &Path, destination: &Path) -> AppResult<()> {
    if fs::symlink_metadata(destination).is_ok() {
        return Err(AppError::new(
            ErrorCode::Conflict,
            "Something with this name is in the archive folder now. Check again.",
        ));
    }
    fs::rename(project, destination).map_err(|error| {
        if error.kind() == io::ErrorKind::CrossesDevices {
            AppError::new(
                ErrorCode::Conflict,
                "The archive folder is on another drive, so the project can't be moved there. Zip it instead.",
            )
        } else {
            AppError::io(
                "Couldn't move the project. A program may have a file of it open.",
                &error,
            )
        }
    })
}

/// How far zipping is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Step {
    Zipping,
    Checking,
    Trashing,
}

/// Zips the project into `destination`, reads the zip back to check it, then moves the
/// project to the trash with `trash`. If anything fails or it's cancelled before the zip is
/// checked, the zip goes to the trash and the project stays.
pub fn zip_project(
    project: &Path,
    plan: &Plan,
    cancel: &AtomicBool,
    trash: fn(&Path) -> AppResult<()>,
    progress: &mut dyn FnMut(Step, u64, u64),
) -> AppResult<()> {
    let skip = build_folders(project, &plan.left_out)?.1;
    let listing = list(project, &skip, cancel)?;
    refuse_links(&listing)?;
    let file = File::create_new(&plan.destination).map_err(|error| {
        if error.kind() == io::ErrorKind::AlreadyExists {
            AppError::new(
                ErrorCode::Conflict,
                "Something with this name is in the archive folder now. Check again.",
            )
        } else {
            AppError::io("Couldn't create the zip.", &error)
        }
    })?;
    let written = write_zip(file, &listing, cancel, progress)
        .and_then(|()| check_zip(&plan.destination, &listing, cancel, progress));
    if let Err(error) = written {
        // Never leave half a zip behind, and never delete it for good.
        let _ = trash(&plan.destination);
        return Err(error);
    }
    progress(Step::Trashing, listing.bytes, listing.bytes);
    trash(project).map_err(|error| {
        AppError::new(
            error.code,
            format!(
                "The zip is ready, but the project couldn't be moved to the trash: {}",
                error.message
            ),
        )
        .with_detail(error.detail.unwrap_or_default())
    })
}

fn write_zip(
    file: File,
    listing: &Listing,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(Step, u64, u64),
) -> AppResult<()> {
    let failed = |error: zip::result::ZipError| {
        AppError::new(ErrorCode::Io, "Couldn't write the zip.").with_detail(error.to_string())
    };
    let mut zip = zip::ZipWriter::new(io::BufWriter::new(file));
    let options = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);
    for folder in &listing.folders {
        zip.add_directory(format!("{folder}/"), options)
            .map_err(failed)?;
    }
    let mut done: u64 = 0;
    let mut buffer = vec![0_u8; 256 * 1024];
    for entry in &listing.files {
        let mut source = File::open(&entry.path).map_err(|error| {
            AppError::io("Couldn't read a file of the project.", &error)
                .with_detail(entry.path.display().to_string())
        })?;
        let file_options = options
            .large_file(entry.size >= u64::from(u32::MAX))
            .last_modified_time(dos_time(entry.modified));
        // Keeps scripts runnable on macOS and Linux.
        #[cfg(unix)]
        let file_options = {
            use std::os::unix::fs::PermissionsExt;
            match source.metadata() {
                Ok(metadata) => file_options.unix_permissions(metadata.permissions().mode()),
                Err(_) => file_options,
            }
        };
        zip.start_file(entry.name.as_str(), file_options)
            .map_err(failed)?;
        let mut copied: u64 = 0;
        loop {
            if cancel.load(Ordering::Relaxed) {
                return Err(AppError::new(
                    ErrorCode::Cancelled,
                    "Archiving was cancelled.",
                ));
            }
            let read = source.read(&mut buffer).map_err(|error| {
                AppError::io("Couldn't read a file of the project.", &error)
                    .with_detail(entry.path.display().to_string())
            })?;
            if read == 0 {
                break;
            }
            let chunk = buffer.get(..read).unwrap_or_default();
            zip.write_all(chunk)
                .map_err(|error| AppError::io("Couldn't write the zip.", &error))?;
            copied += read as u64;
            done += read as u64;
            progress(Step::Zipping, done, listing.bytes);
        }
        unchanged(entry, copied)?;
    }
    let mut writer = zip.finish().map_err(failed)?;
    writer
        .flush()
        .map_err(|error| AppError::io("Couldn't write the zip.", &error))?;
    writer
        .into_inner()
        .map_err(|error| AppError::io("Couldn't write the zip.", error.error()))?
        .sync_all()
        .map_err(|error| AppError::io("Couldn't write the zip.", &error))
}

/// A file that changed while it was zipped stops the archiving: the zip wouldn't match it.
fn unchanged(entry: &Entry, copied: u64) -> AppResult<()> {
    let now = fs::symlink_metadata(&entry.path).ok();
    let same = now.is_some_and(|m| m.len() == entry.size && m.modified().ok() == entry.modified);
    if same && copied == entry.size {
        return Ok(());
    }
    Err(AppError::new(
        ErrorCode::Conflict,
        "A file changed while it was zipped. Close the programs that use the project, and try again.",
    )
    .with_detail(entry.name.clone()))
}

/// Reads every entry back. The zip crate checks each one's CRC-32 when it's read to the end.
fn check_zip(
    zip_path: &Path,
    listing: &Listing,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(Step, u64, u64),
) -> AppResult<()> {
    let broken = |detail: String| {
        AppError::new(
            ErrorCode::Io,
            "The zip didn't pass the check, so the project stays.",
        )
        .with_detail(detail)
    };
    let file =
        File::open(zip_path).map_err(|error| AppError::io("Couldn't read the zip.", &error))?;
    let mut zip =
        zip::ZipArchive::new(io::BufReader::new(file)).map_err(|e| broken(e.to_string()))?;
    let expected: std::collections::HashMap<&str, u64> = listing
        .files
        .iter()
        .map(|entry| (entry.name.as_str(), entry.size))
        .collect();
    let mut files_found = 0_usize;
    let mut folders_found = 0_usize;
    let mut done: u64 = 0;
    for index in 0..zip.len() {
        if cancel.load(Ordering::Relaxed) {
            return Err(AppError::new(
                ErrorCode::Cancelled,
                "Archiving was cancelled.",
            ));
        }
        let mut entry = zip.by_index(index).map_err(|e| broken(e.to_string()))?;
        let name = entry.name().map_err(|e| broken(e.to_string()))?.to_string();
        if entry.is_dir() {
            folders_found += 1;
            continue;
        }
        let Some(&size) = expected.get(name.as_str()) else {
            return Err(broken(format!("{name} shouldn't be in it")));
        };
        let read =
            io::copy(&mut entry, &mut io::sink()).map_err(|e| broken(format!("{name}: {e}")))?;
        if read != size || entry.size() != size {
            return Err(broken(format!("{name} has the wrong size")));
        }
        files_found += 1;
        done += read;
        progress(Step::Checking, done, listing.bytes);
    }
    if files_found != listing.files.len() || folders_found != listing.folders.len() {
        return Err(broken("Not every file is in it.".to_string()));
    }
    Ok(())
}

/// The zip format's local time, in UTC; 1980 for anything it can't hold.
fn dos_time(modified: Option<SystemTime>) -> zip::DateTime {
    let seconds = modified
        .and_then(|time| time.duration_since(SystemTime::UNIX_EPOCH).ok())
        .map_or(0, |duration| duration.as_secs());
    let days = (seconds / 86_400) as i64;
    let rest = seconds % 86_400;
    // Howard Hinnant's days-to-civil.
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    let parts = (
        u16::try_from(year),
        u8::try_from(month),
        u8::try_from(day),
        u8::try_from(rest / 3_600),
        u8::try_from(rest % 3_600 / 60),
        u8::try_from(rest % 60),
    );
    match parts {
        (Ok(y), Ok(mo), Ok(d), Ok(h), Ok(mi), Ok(s)) => {
            zip::DateTime::from_date_and_time(y, mo, d, h, mi, s).unwrap_or_default()
        }
        _ => zip::DateTime::default(),
    }
}

#[cfg(test)]
#[path = "archive_tests.rs"]
mod tests;
