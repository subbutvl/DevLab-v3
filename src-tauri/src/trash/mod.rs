//! Moves files and folders to the Recycle Bin or Trash, **never** deleting them for good
//! (ADR-0007 §4).
//!
//! On Windows, asking for that isn't enough. What happens to an item that can't be
//! recycled, for example because it's too big, depends on `FOF_WANTNUKEWARNING` (tested on
//! Windows 11 on 2026-11-30, with nobody able to answer a dialog):
//! - **With it,** Windows asks whether to delete the item for good. After "Yes", it reports
//!   the same success as for a recycled item. The `trash` crate works like this, so DevLab
//!   would say that the item is in the Recycle Bin. That's why it's only used on macOS,
//!   where the system call for the Trash never deletes permanently.
//! - **Without it,** nothing is asked, so DevLab has to protect the item itself:
//!   - **Folders:** Windows first fails to recycle the folder, then deletes its contents one
//!     by one. It calls us before each one, so refusing the first one keeps everything.
//!   - **Files:** Windows says that the file will be recycled, erases it, and reports
//!     success. Nothing that can be checked first prevents that. So
//!     [`keep_until_recycled`] gives the file a second name, and uses it to bring the file
//!     back.

#[cfg(windows)]
mod windows;

use crate::error::{AppError, AppResult, ErrorCode};
use std::path::Path;

/// Why something wasn't moved to the trash.
#[derive(Debug, PartialEq, Eq)]
pub enum Failure {
    /// It can't be recycled. It may have been deleted instead. Only Windows reports this.
    #[cfg_attr(not(windows), allow(dead_code))]
    NotRecycled,
    Other(String),
}

#[cfg(windows)]
const NAME: &str = "Recycle Bin";
#[cfg(not(windows))]
const NAME: &str = "Trash";

/// `path` must be a real file or folder, not a link. Slow: call it off the main thread.
pub fn move_to_trash(path: &Path) -> AppResult<()> {
    let metadata = std::fs::symlink_metadata(path)
        .map_err(|error| AppError::io("Couldn't find the file to delete.", &error))?;
    if metadata.is_dir() {
        return recycle(path).map_err(|failure| explain(failure, path));
    }
    if !metadata.is_file() {
        return Err(AppError::invalid_input("This isn't a regular file."));
    }
    #[cfg(windows)]
    return keep_until_recycled(path, recycle);
    #[cfg(not(windows))]
    recycle(path).map_err(|failure| explain(failure, path))
}

fn explain(failure: Failure, path: &Path) -> AppError {
    let (reason, detail) = match failure {
        Failure::NotRecycled => (
            "It may be too big, or this drive may not have one.",
            path.display().to_string(),
        ),
        Failure::Other(detail) => ("It may be open in another program.", detail),
    };
    AppError::new(
        ErrorCode::Io,
        format!("Couldn't move this to the {NAME}, so nothing was deleted. {reason}"),
    )
    .with_detail(detail)
}

/// On a thread of its own, because COM depends on how its thread was set up. A panic
/// counts as a failure.
#[cfg(windows)]
fn recycle(path: &Path) -> Result<(), Failure> {
    let path = path.to_path_buf();
    std::thread::spawn(move || windows::recycle(&path))
        .join()
        .unwrap_or_else(|_| Err(Failure::Other("The delete stopped unexpectedly.".into())))
}

/// `NsFileManager`, because the default puts the file name into an AppleScript.
#[cfg(target_os = "macos")]
fn recycle(path: &Path) -> Result<(), Failure> {
    use trash::macos::{DeleteMethod, TrashContextExtMacos};
    let mut context = trash::TrashContext::new();
    context.set_delete_method(DeleteMethod::NsFileManager);
    context
        .delete(path)
        .map_err(|error| Failure::Other(error.to_string()))
}

#[cfg(not(any(windows, target_os = "macos")))]
fn recycle(_path: &Path) -> Result<(), Failure> {
    Err(Failure::NotRecycled)
}

/// Gives a file a second name (a hard link) until `recycle` confirms that it's in the
/// Recycle Bin. If the file is gone but wasn't recycled, the second name brings it back.
/// If there can't be a second name, the file isn't deleted at all.
///
/// Only ever removes one of two names of the same file, never its contents.
#[cfg_attr(not(windows), allow(dead_code))]
fn keep_until_recycled(
    path: &Path,
    recycle: impl FnOnce(&Path) -> Result<(), Failure>,
) -> AppResult<()> {
    use std::fs;

    let backup = path.with_file_name(format!(".devlab-{}.tmp", uuid::Uuid::new_v4()));
    fs::hard_link(path, &backup).map_err(|error| {
        AppError::new(
            ErrorCode::Io,
            format!("DevLab can't safely delete files here, so nothing was deleted. Use {NAME} actions in your file manager instead."),
        )
        .with_detail(error.to_string())
    })?;
    // Anything that goes wrong from here on must say where the file is.
    let kept = |reason: &str| {
        AppError::new(
            ErrorCode::Io,
            format!(
                "{reason} Nothing is lost: the file is in the same folder, as \"{}\".",
                backup.file_name().unwrap_or_default().to_string_lossy()
            ),
        )
        .with_detail(backup.display().to_string())
    };

    match recycle(path) {
        Ok(()) => fs::remove_file(&backup).map_err(|_| {
            AppError::new(
                ErrorCode::Io,
                format!("The file is in the {NAME}, but a temporary copy of its name is left."),
            )
            .with_detail(backup.display().to_string())
        }),
        Err(failure) => {
            // Fails if the name is taken, so nothing is overwritten.
            match fs::hard_link(&backup, path) {
                Ok(()) => {}
                Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
                    if !same_contents(path, &backup) {
                        return Err(kept("The file wasn't deleted, but its name is taken now."));
                    }
                }
                Err(_) => return Err(kept("The file wasn't recycled, and couldn't be put back.")),
            }
            fs::remove_file(&backup)
                .map_err(|_| kept("The file wasn't deleted, but a second name is left."))?;
            Err(explain(failure, path))
        }
    }
}

/// Whether `path` is still the file that `backup` is a second name of. Another program may
/// have created a new file there. If unsure, it isn't, so the backup is kept.
fn same_contents(path: &Path, backup: &Path) -> bool {
    let facts = |path: &Path| {
        let metadata = std::fs::symlink_metadata(path).ok()?;
        metadata
            .is_file()
            .then(|| Some((metadata.len(), metadata.modified().ok()?)))?
    };
    matches!((facts(path), facts(backup)), (Some(a), Some(b)) if a == b)
}

#[cfg(test)]
mod tests;
