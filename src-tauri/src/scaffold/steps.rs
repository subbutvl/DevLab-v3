//! What runs to create a project: `dotnet new`, or installing an npm tool and running it.
//! For a template package, npm only downloads it, and DevLab copies its files (ADR-0013).

use super::create::{check_above, DOTNET_REFUSED};
use super::npm::{self, Package};
use super::templates::Choice;
use super::{expo, run, tools};
use crate::error::{AppError, AppResult};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tokio::sync::Notify;

const TIMEOUT: Duration = Duration::from_secs(5 * 60);
/// Not an id, so it's never taken for a private folder of a tool.
const DOTNET_HOME: &str = "dotnet-home";

/// `base` is always DevLab's own folder for new projects.
#[derive(Debug, Clone)]
pub enum Tool {
    Dotnet {
        program: PathBuf,
        version: String,
    },
    Npm {
        node: tools::Node,
        package: &'static Package,
    },
}

/// What a tool downloads before it runs, for the questions.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Download {
    /// The tool and its exact version.
    name: String,
    /// At most this many packages, with the tool itself.
    packages: usize,
    /// Whether it's a tool that runs. If not, DevLab only copies its files.
    runs: bool,
}

impl Tool {
    /// Finds it, and checks its version and the folders above `base`. Changes nothing.
    /// `forbidden` must be canonical.
    pub async fn find(choice: &Choice, base: &Path, forbidden: &[PathBuf]) -> AppResult<Self> {
        let tool = match choice.package() {
            None => {
                let (program, version) = tools::dotnet(forbidden).await?;
                Self::Dotnet { program, version }
            }
            Some(package) => {
                let node = tools::node(forbidden).await?;
                package.check_node(&node.version)?;
                Self::Npm { node, package }
            }
        };
        check_above(base, tool.refused())?;
        Ok(tool)
    }

    /// What can't be in a folder above the one where it works.
    pub fn refused(&self) -> &'static [&'static str] {
        match self {
            Self::Dotnet { .. } => DOTNET_REFUSED,
            Self::Npm { .. } => npm::REFUSED,
        }
    }

    /// Its name and version, to show.
    pub fn label(&self) -> String {
        match self {
            Self::Dotnet { version, .. } => format!(".NET SDK {version}"),
            Self::Npm { node, package } => format!(
                "{} {} with Node.js {}",
                package.name, package.version, node.version
            ),
        }
    }

    pub fn download(&self) -> Option<Download> {
        match self {
            Self::Dotnet { .. } => None,
            Self::Npm { package, .. } => Some(Download {
                name: format!("{} {}", package.name, package.version),
                packages: package.package_count(),
                runs: package.runs(),
            }),
        }
    }

    /// The arguments for the program, for each step.
    fn steps(&self, choice: &Choice, base: &Path, name: &str) -> Vec<Vec<String>> {
        let args = choice.args(name);
        match self {
            Self::Dotnet { .. } => vec![args],
            Self::Npm { node, package } => {
                let run = package.script(base).map(|script| {
                    let script = script.display().to_string();
                    std::iter::once(script).chain(args).collect()
                });
                std::iter::once(package.install_args(&node.npm_cli))
                    .chain(run)
                    .collect()
            }
        }
    }

    fn program(&self) -> &Path {
        match self {
            Self::Dotnet { program, .. } => program,
            Self::Npm { node, .. } => &node.program,
        }
    }

    /// Exactly what runs, in this order: each program and its arguments.
    pub fn commands(&self, choice: &Choice, base: &Path, name: &str) -> Vec<Vec<String>> {
        let program = self.program().display().to_string();
        let steps = self.steps(choice, base, name).into_iter();
        steps
            .map(|args| std::iter::once(program.clone()).chain(args).collect())
            .collect()
    }

    /// Creates its own folders. Nothing is downloaded.
    pub fn prepare(&self, base: &Path) -> AppResult<()> {
        match self {
            Self::Dotnet { .. } => std::fs::create_dir_all(base.join(DOTNET_HOME))
                .map_err(|error| AppError::io("Couldn't create a folder for the tool.", &error)),
            Self::Npm { package, .. } => {
                package.prepare(base)?;
                // The tool's folder is deeper than the one that was checked before.
                package
                    .dir(base)
                    .parent()
                    .map_or(Ok(()), |dir| check_above(dir, npm::REFUSED))
            }
        }
    }

    /// Runs every step, after the user confirmed the commands. The tool works in `work`,
    /// and can only be stopped with `cancel`.
    pub async fn run(
        &self,
        choice: &Choice,
        base: &Path,
        work: &Path,
        name: &str,
        cancel: &Notify,
        on_line: &(dyn Fn(String) + Send + Sync),
    ) -> AppResult<()> {
        let steps = self.steps(choice, base, name);
        let program = self.program();
        match (self, steps.as_slice()) {
            (Self::Dotnet { .. }, [args]) => {
                let home = base.join(DOTNET_HOME);
                let command = tools::dotnet_command(program, args, work, &home);
                run::run(command, cancel, TIMEOUT, on_line).await
            }
            (Self::Npm { package, .. }, [install]) => {
                let command = tools::npm_command(program, install, &package.dir(base));
                run::run(command, cancel, TIMEOUT, on_line).await
            }
            (Self::Npm { package, .. }, [install, args]) => {
                let command = tools::npm_command(program, install, &package.dir(base));
                run::run(command, cancel, TIMEOUT, on_line).await?;
                package.check_installed(base)?;
                let command = tools::npm_tool_command(program, args, work, &npm::home(base));
                run::run(command, cancel, TIMEOUT, on_line).await
            }
            _ => Err(AppError::invalid_input("This template can't be created.")),
        }
    }

    /// After `run`: copies the files of a template package to a new folder in `work`. Does
    /// nothing for tools, because they created it themselves. Blocks.
    pub fn copy_template(&self, base: &Path, work: &Path, name: &str) -> AppResult<()> {
        match self {
            Self::Npm { package, .. } if !package.runs() => {
                expo::copy(&package.check_template(base)?, &work.join(name))
            }
            _ => Ok(()),
        }
    }
}

/// The native question before a download. The webview can't answer it.
pub struct Question {
    pub title: &'static str,
    pub accept: &'static str,
    pub text: String,
}

impl Question {
    pub fn new(download: &Download, commands: &[Vec<String>]) -> Self {
        let (title, accept) = if download.runs {
            ("Download and run this tool?", "Download and run")
        } else {
            ("Download this template?", "Download")
        };
        let text = confirmation(download, commands);
        Self {
            title,
            accept,
            text,
        }
    }
}

fn confirmation(download: &Download, commands: &[Vec<String>]) -> String {
    let commands: Vec<_> = commands
        .iter()
        .map(|command| {
            let parts: Vec<_> = command.iter().map(|part| quoted(part)).collect();
            crate::security::text::readable(&parts.join(" "), 1_000)
        })
        .collect();
    let packages = if download.packages == 1 {
        "1 package".to_string()
    } else {
        format!("up to {} packages", download.packages)
    };
    if !download.runs {
        return format!(
            "DevLab will use npm to download {} ({packages}), a template for a project:\n\n{}\n\n\
             It has an exact version, and npm checks that it's the one that DevLab expects. \
             DevLab only copies its files, and no code from it runs now. But it can run when \
             you work on the project, so this isn't a guarantee that it's safe.",
            download.name,
            commands.join("\n\n")
        );
    }
    format!(
        "DevLab will use npm to download {} ({packages}), and then run it:\n\n{}\n\nEvery \
         package has an exact version, and npm checks that it's the one that DevLab expects. \
         Install scripts are off. But the tool can do anything that you can do on this \
         computer, so this isn't a guarantee that it's safe.",
        download.name,
        commands.join("\n\n")
    )
}

/// Only to show it. Nothing is ever started from this text.
fn quoted(part: &str) -> String {
    if part.contains(char::is_whitespace) {
        format!("\"{part}\"")
    } else {
        part.to_string()
    }
}

#[cfg(test)]
#[path = "steps_tests.rs"]
mod tests;
