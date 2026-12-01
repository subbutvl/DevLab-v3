//! Exact changes to the files of a new project, such as for a CSS framework (ADR-0011 and
//! ADR-0012 §5). Tools and templates have exact versions, so their files are known. Each
//! edit has to match exactly once. If one doesn't, nothing is written, and the project
//! isn't created.

use crate::error::{AppError, AppResult, ErrorCode};
use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io::Read;
use std::path::Path;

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

/// Changes files in `project`, which `create::check_result` checked: it has no links. All
/// edits are checked before the first file is written. `name` passed `create::check_name`,
/// so it's safe in JSON too.
pub fn apply(project: &Path, edits: &[Edit], name: &str) -> AppResult<()> {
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
