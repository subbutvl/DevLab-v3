//! Adds basic files to a new project (SPEC-phase-4.md §5). A file from the tool always
//! stays: this never replaces one, and never adds a second README or license.

use crate::error::{AppError, AppResult};
use crate::file_edits::create_file;
use crate::security::text::readable;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

const MAX_DESCRIPTION: usize = 500;
const MAX_HOLDER: usize = 100;

const APACHE: &str = include_str!("files/apache-2.0.txt");
const MIT: &str = include_str!("files/mit.txt");
const EDITORCONFIG: &str = include_str!("files/editorconfig.txt");
pub const DOTNET_GITIGNORE: &str = include_str!("files/dotnet.gitignore");

/// What DevLab can add. Each template lists the ones that its tool doesn't create.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Basic {
    Readme,
    Gitignore,
    Editorconfig,
    License,
}

impl Basic {
    pub fn file(self) -> &'static str {
        match self {
            Self::Readme => "README.md",
            Self::Gitignore => ".gitignore",
            Self::Editorconfig => ".editorconfig",
            Self::License => "LICENSE",
        }
    }

    /// Whether a file with this name already does the same. Windows and macOS usually
    /// ignore case.
    fn is_like(self, name: &str) -> bool {
        let name = name.to_lowercase();
        let stem = name.split('.').next().unwrap_or_default();
        match self {
            Self::Readme => stem == "readme",
            Self::License => ["license", "licence", "copying", "unlicense"].contains(&stem),
            Self::Gitignore | Self::Editorconfig => name == self.file(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum License {
    Mit { holder: String, year: u16 },
    Apache,
}

/// What the user chose. The webview never sends a path or a whole file.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Basics {
    /// The description in the README, or None without a README.
    pub readme: Option<String>,
    pub gitignore: bool,
    pub editorconfig: bool,
    pub license: Option<License>,
}

impl Basics {
    pub fn chosen(&self) -> Vec<Basic> {
        [
            (self.readme.is_some(), Basic::Readme),
            (self.gitignore, Basic::Gitignore),
            (self.editorconfig, Basic::Editorconfig),
            (self.license.is_some(), Basic::License),
        ]
        .into_iter()
        .filter_map(|(chosen, basic)| chosen.then_some(basic))
        .collect()
    }

    /// `available` are the ones that the template has.
    pub fn check(&self, available: &[Basic]) -> AppResult<()> {
        if let Some(other) = self.chosen().iter().find(|b| !available.contains(b)) {
            return Err(
                AppError::invalid_input("DevLab can't add this file to this template.")
                    .with_detail(other.file()),
            );
        }
        if let Some(description) = &self.readme {
            check_line(description, MAX_DESCRIPTION, "description")?;
        }
        if let Some(License::Mit { holder, year }) = &self.license {
            check_line(holder, MAX_HOLDER, "name in the license")?;
            if holder.trim().is_empty() {
                return Err(AppError::invalid_input(
                    "Enter the name for the license. It's the copyright holder.",
                ));
            }
            if !(1970..=9999).contains(year) {
                return Err(AppError::invalid_input("This year can't be used."));
            }
        }
        Ok(())
    }

    fn text(&self, basic: Basic, name: &str, gitignore: &str) -> String {
        match (basic, &self.readme, &self.license) {
            (Basic::Readme, Some(description), _) if !description.trim().is_empty() => {
                format!("# {name}\n\n{}\n", description.trim())
            }
            (Basic::Readme, ..) => format!("# {name}\n"),
            (Basic::Gitignore, ..) => gitignore.to_string(),
            (Basic::Editorconfig, ..) => EDITORCONFIG.to_string(),
            (Basic::License, _, Some(License::Mit { holder, year })) => {
                format!(
                    "MIT License\n\nCopyright (c) {year} {}\n\n{MIT}",
                    holder.trim()
                )
            }
            (Basic::License, ..) => APACHE.to_string(),
        }
    }

    /// Writes them into `project`, which `create::check_result` checked. Returns the ones
    /// that it left out, because the tool created such a file. `check` comes first.
    pub fn write(
        &self,
        project: &Path,
        name: &str,
        gitignore: &str,
    ) -> AppResult<Vec<&'static str>> {
        let failed = |error| AppError::io("Couldn't add the basic files.", &error);
        let mut names = Vec::new();
        for entry in fs::read_dir(project).map_err(failed)? {
            let entry = entry.map_err(failed)?;
            names.push(entry.file_name().to_string_lossy().into_owned());
        }
        let mut kept = Vec::new();
        for basic in self.chosen() {
            if names.iter().any(|name| basic.is_like(name)) {
                kept.push(basic.file());
            } else {
                let text = self.text(basic, name, gitignore);
                create_file(&project.join(basic.file()), text.as_bytes())?;
            }
        }
        Ok(kept)
    }
}

/// One line of plain text.
fn check_line(text: &str, max: usize, what: &str) -> AppResult<()> {
    if text.chars().count() > max {
        return Err(AppError::invalid_input(format!(
            "Use at most {max} characters for the {what}."
        )));
    }
    if readable(text, max) != text {
        return Err(AppError::invalid_input(format!(
            "The {what} has to be one line, without hidden characters."
        )));
    }
    Ok(())
}

#[cfg(test)]
#[path = "basics_tests.rs"]
mod tests;
