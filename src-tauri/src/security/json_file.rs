//! Small JSON files that only Rust writes (`roots.json`, `apps.json`).

use crate::error::{AppError, AppResult, ErrorCode};
use serde::{de::DeserializeOwned, Serialize};
use std::fs;
use std::path::Path;

/// Reads `file`. A missing file gives the default. A corrupt one is moved aside to
/// `<name>.json.corrupt`, so the app still starts, with the default.
pub fn load<T: DeserializeOwned + Default>(file: &Path) -> T {
    let Ok(text) = fs::read_to_string(file) else {
        return T::default();
    };
    serde_json::from_str(&text).unwrap_or_else(|error| {
        eprintln!(
            "{} is corrupt ({error}); starting without it",
            file.display()
        );
        let _ = fs::rename(file, file.with_extension("json.corrupt"));
        T::default()
    })
}

/// Writes to a temp file, then renames it over the old one.
pub fn save<T: Serialize>(file: &Path, value: &T) -> AppResult<()> {
    let failed = |error: &std::io::Error| AppError::io("Couldn't save DevLab's data.", error);
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir).map_err(|error| failed(&error))?;
    }
    let json = serde_json::to_string_pretty(value).map_err(|error| {
        AppError::new(ErrorCode::Io, "Couldn't save DevLab's data.").with_detail(error.to_string())
    })?;
    let temp = file.with_extension("json.tmp");
    fs::write(&temp, json).map_err(|error| failed(&error))?;
    fs::rename(&temp, file).map_err(|error| failed(&error))
}
