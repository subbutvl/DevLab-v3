//! Exact changes to the files of a new project, such as for a CSS framework, and new files
//! (ADR-0011 and ADR-0012 §5). Tools and templates have exact versions, so their files are
//! known. Each edit has to match exactly once, and a new file never replaces one. If one
//! doesn't fit, nothing is written, and the project isn't created.

use crate::error::{AppError, AppResult, ErrorCode};
use crate::file_edits::create_file;
use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io::{ErrorKind, Read};
use std::path::{Component, Path};

const MAX_FILE: u64 = 256 * 1024;

#[derive(Debug, PartialEq, Eq)]
pub struct Edit {
    pub file: &'static str,
    find: &'static str,
    /// `{name}` is the project's name, and `{scheme}` is the name without dashes.
    replace: &'static str,
}

pub const fn edit(file: &'static str, find: &'static str, replace: &'static str) -> Edit {
    Edit {
        file,
        find,
        replace,
    }
}

/// A file that DevLab adds. Its path is relative, with `/`, and its folders are created if
/// they're missing.
#[derive(Debug, PartialEq, Eq)]
pub struct NewFile {
    pub file: &'static str,
    pub text: &'static str,
}

/// Changes files in `project`, which `create::check_result` checked: it has no links. All
/// edits and new files are checked before the first one is written. `name` passed
/// `create::check_name`, so it's safe in JSON too.
pub fn apply<'a>(
    project: &Path,
    edits: impl IntoIterator<Item = &'a Edit>,
    files: &[&NewFile],
    name: &str,
) -> AppResult<()> {
    let mut texts = BTreeMap::new();
    for edit in edits {
        let text = match texts.remove(edit.file) {
            Some(text) => text,
            None => read(&project.join(edit.file)).ok_or_else(|| unexpected(edit))?,
        };
        if text.matches(edit.find).count() != 1 {
            return Err(unexpected(edit));
        }
        let replace = edit
            .replace
            .replace("{name}", name)
            .replace("{scheme}", &name.replace('-', ""));
        texts.insert(edit.file, text.replacen(edit.find, &replace, 1));
    }
    for new in files {
        let path = Path::new(new.file);
        if !path
            .components()
            .all(|part| matches!(part, Component::Normal(_)))
        {
            return Err(
                AppError::invalid_input("DevLab can't add this file.").with_detail(new.file)
            );
        }
        // Anything that isn't clearly missing counts, and so does anything but a folder
        // where one has to be.
        let missing = fs::symlink_metadata(project.join(new.file))
            .is_err_and(|error| error.kind() == ErrorKind::NotFound);
        let mut folders = path.ancestors().skip(1);
        let folders = folders.all(|folder| match fs::symlink_metadata(project.join(folder)) {
            Ok(metadata) => metadata.is_dir(),
            Err(error) => error.kind() == ErrorKind::NotFound,
        });
        if !missing || !folders {
            return Err(AppError::new(
                ErrorCode::Conflict,
                "A file that DevLab adds is already there, so nothing was changed.",
            )
            .with_detail(new.file));
        }
    }
    for new in files {
        let path = project.join(new.file);
        if let Some(folder) = path.parent() {
            // `project` has no links, and every part of the path is a plain name.
            fs::create_dir_all(folder).map_err(|error| {
                AppError::io("Couldn't create a folder in the new project.", &error)
            })?;
        }
        create_file(&path, new.text.as_bytes())?;
    }
    for (file, text) in texts {
        fs::write(project.join(file), text)
            .map_err(|error| AppError::io("Couldn't change the new project's files.", &error))?;
    }
    Ok(())
}

/// With `\n` line ends. None if it's missing, not a file, too large, or not text.
fn read(path: &Path) -> Option<String> {
    if !fs::symlink_metadata(path).ok()?.is_file() {
        return None;
    }
    let mut text = String::new();
    let mut file = File::open(path).ok()?.take(MAX_FILE + 1);
    let length = file.read_to_string(&mut text).ok()?;
    (length as u64 <= MAX_FILE).then(|| text.replace("\r\n", "\n"))
}

fn unexpected(edit: &Edit) -> AppError {
    AppError::new(
        ErrorCode::LaunchFailed,
        "A file isn't what DevLab expected, so it couldn't make its changes.",
    )
    .with_detail(edit.file)
}

#[cfg(test)]
#[path = "edits_tests.rs"]
mod tests;
