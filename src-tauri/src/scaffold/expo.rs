//! Expo's templates (ADR-0013). `create-expo` isn't used: it always starts npm itself, on
//! Windows through `cmd`. DevLab copies the files of a template package, and makes the
//! changes that `create-expo` 5.1.10 makes. No code from the package runs.

use super::create::{self, copy_all};
use super::edits::{edit, Edit};
use crate::error::{AppError, AppResult, ErrorCode};
use std::fs;
use std::path::{Path, PathBuf};

/// `create-expo` refuses these too, because they're also names of packages that the project
/// uses.
const FORBIDDEN: &[&str] = &[
    "react-native",
    "react",
    "react-dom",
    "react-native-web",
    "expo",
    "expo-router",
];

pub fn check_name(name: &str) -> AppResult<()> {
    if FORBIDDEN.contains(&name) {
        return Err(AppError::invalid_input(
            "An Expo project can't have this name, because it uses a package with the same name.",
        )
        .with_detail(name));
    }
    Ok(())
}

const PACKAGE: &str = "package.json";
const APP: &str = "app.json";

/// The name and the scheme of its links. `package.json` loses what is only about the
/// template, and becomes private, so it can't be published by accident.
pub const DEFAULT: &[Edit] = &[
    edit(
        APP,
        "    \"name\": \"HelloWorld\",\n    \"slug\": \"expo-template-default\",\n",
        "    \"name\": \"{name}\",\n    \"slug\": \"{name}\",\n",
    ),
    edit(
        APP,
        "    \"scheme\": \"helloworld\",\n",
        "    \"scheme\": \"{scheme}\",\n",
    ),
    edit(
        PACKAGE,
        "{
  \"name\": \"expo-template-default\",
  \"version\": \"58.0.36\",
  \"license\": \"0BSD\",
  \"repository\": {
    \"type\": \"git\",
    \"url\": \"https://github.com/expo/expo.git\",
    \"directory\": \"templates/expo-template-default\"
  },
",
        "{\n  \"name\": \"{name}\",\n  \"version\": \"1.0.0\",\n",
    ),
    edit(
        PACKAGE,
        "    \"lint\": \"expo lint\"\n  }\n}",
        "    \"lint\": \"expo lint\"\n  },\n  \"private\": true\n}\n",
    ),
];

pub const BLANK: &[Edit] = &[
    edit(
        APP,
        "    \"name\": \"HelloWorld\",\n    \"slug\": \"expo-template-blank-typescript\",\n",
        "    \"name\": \"{name}\",\n    \"slug\": \"{name}\",\n",
    ),
    edit(
        PACKAGE,
        "{
  \"name\": \"expo-template-blank-typescript\",
  \"description\": \"The Blank project template includes the minimum dependencies to run and an empty root component.\",
  \"license\": \"0BSD\",
  \"version\": \"58.0.36\",
  \"repository\": {
    \"type\": \"git\",
    \"url\": \"https://github.com/expo/expo.git\",
    \"directory\": \"templates/expo-template-blank-typescript\"
  },
",
        "{\n  \"name\": \"{name}\",\n  \"version\": \"1.0.0\",\n",
    ),
    edit(
        PACKAGE,
        "    \"web\": \"expo start --web\"\n  }\n}",
        "    \"web\": \"expo start --web\"\n  },\n  \"private\": true\n}\n",
    ),
];

/// npm never publishes a `.gitignore`, so the templates have other names for hidden files.
fn renamed(path: &Path) -> PathBuf {
    path.iter()
        .map(|part| match part.to_str() {
            Some("gitignore") => ".gitignore".as_ref(),
            Some("_vscode") => ".vscode".as_ref(),
            _ => part,
        })
        .collect()
}

/// Copies every file of the package `source` to the new folder `project`. `source` comes
/// from `Package::check_template`. Links, special files and git repositories are refused
/// before anything is copied, and nothing is replaced.
pub fn copy(source: &Path, project: &Path) -> AppResult<()> {
    let unexpected = |error: AppError| {
        AppError::new(
            ErrorCode::LaunchFailed,
            "The template isn't what DevLab expected, so it wasn't copied.",
        )
        .with_detail(error.detail.unwrap_or(error.message))
    };
    let files = create::list_all(source).map_err(unexpected)?;
    fs::create_dir(project)
        .and_then(|()| copy_all(source, project, &files, renamed))
        .map_err(|error| AppError::io("Couldn't copy the template.", &error))
}

#[cfg(test)]
#[path = "expo_tests.rs"]
mod tests;
