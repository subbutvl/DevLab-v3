//! The AI context library (SPEC-phase-3.md). So far, this only reads.

use super::{blocking, project_dir};
use crate::context::{self, Found, Patterns, RawPattern};
use crate::error::AppResult;
use crate::scanner::SkipDirs;
use crate::security::roots::RootsStore;
use tauri::State;

/// Finds the AI context files of one project. It only returns names, sizes and dates.
#[tauri::command]
pub async fn context_find(
    roots: State<'_, RootsStore>,
    project: String,
    patterns: Vec<RawPattern>,
    skip_dirs: Vec<String>,
) -> AppResult<Found> {
    let dir = project_dir(&project, &roots.allowed_paths()?)?;
    let patterns = Patterns::new(&patterns)?;
    let skip = SkipDirs::new(&skip_dirs)?;
    blocking(move || context::find(&dir, &patterns, &skip)).await
}
