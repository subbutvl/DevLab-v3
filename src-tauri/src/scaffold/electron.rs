//! Electron with React, from electron-vite's starter (SPEC-phase-5.md §5.5). The starter only
//! copies files. DevLab runs it with `--skip`, so it asks no questions, and with a name that
//! is already a valid package name, so it doesn't ask for one either.

use crate::error::{AppError, AppResult};

/// The packages of its `react-ts` template. npm refuses to install a package with the
/// project's own name.
const FORBIDDEN: &[&str] = &[
    "electron",
    "electron-builder",
    "electron-vite",
    "eslint",
    "eslint-plugin-react",
    "eslint-plugin-react-hooks",
    "eslint-plugin-react-refresh",
    "prettier",
    "react",
    "react-dom",
    "typescript",
    "vite",
];

pub fn check_name(name: &str) -> AppResult<()> {
    if FORBIDDEN.contains(&name) {
        return Err(AppError::invalid_input(
            "An Electron project can't have this name, because it uses a package with the same name.",
        )
        .with_detail(name));
    }
    Ok(())
}

#[cfg(test)]
#[path = "electron_tests.rs"]
mod tests;
