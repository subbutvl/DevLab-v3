//! The npm tools that create projects (ADR-0011 §3 and §5). Each one has a lockfile in
//! `npm/`, with the exact version and checksum of every package that it needs.
//!
//! DevLab installs a tool with `npm ci` in its own folder, then runs its file with `node`.
//! It doesn't use `npx`: that starts tools through a shell, and runs a package with the
//! right version from a `node_modules` in any folder above.

use crate::error::{AppError, AppResult};
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

/// Not ids, so they're never taken for a private folder of a tool.
const TOOLS: &str = "npm-tools";
const HOME: &str = "npm-home";

/// Not allowed in any folder above the tools. Node.js looks for missing packages in each
/// `node_modules`, such as the optional one with the compiled part of `create-tauri-app`.
/// The Angular CLI doesn't create a project below its settings. A `.npmrc` or
/// `package.json` is fine: `npm ci` ignores them, because of its own `package.json` and
/// `--no-workspaces`.
pub const REFUSED: &[&str] = &["node_modules", "angular.json", ".angular.json"];

const PACKAGE_JSON: &str = "package.json";
const LOCKFILE: &str = "package-lock.json";

/// The order is the one that `npm ci` needs, and all of them are fixed.
const INSTALL: &[&str] = &[
    "ci",
    "--ignore-scripts",
    // Settings and workspaces in the folders above don't count.
    "--no-workspaces",
    // The user's own npm settings still do, such as a company's registry. These could stop
    // it from working.
    "--no-global",
    "--include=optional",
    "--install-strategy=hoisted",
    "--no-audit",
    "--no-fund",
    "--no-update-notifier",
];

#[derive(Debug)]
pub struct Package {
    pub name: &'static str,
    pub version: &'static str,
    folder: &'static str,
    /// Its own file, in its folder.
    script: &'static str,
    package_json: &'static str,
    lockfile: &'static str,
    /// The oldest versions of Node.js that it supports, oldest first: one for each major
    /// version, and all major versions after the last.
    node: &'static [(u64, u64, u64)],
}

macro_rules! package {
    ($name:literal, $version:literal, $folder:literal, $script:literal, $node:expr) => {
        Package {
            name: $name,
            version: $version,
            folder: $folder,
            script: $script,
            package_json: include_str!(concat!("npm/", $folder, "/package.json")),
            lockfile: include_str!(concat!("npm/", $folder, "/package-lock.json")),
            node: $node,
        }
    };
}

pub static CREATE_VITE: Package = package!(
    "create-vite",
    "9.3.4",
    "create-vite",
    "index.js",
    &[(20, 19, 0), (22, 12, 0)]
);
pub static CREATE_NEXT_APP: Package = package!(
    "create-next-app",
    "16.4.6",
    "create-next-app",
    "dist/index.js",
    &[(20, 9, 0)]
);
pub static ANGULAR_CLI: Package = package!(
    "@angular/cli",
    "22.3.0",
    "angular-cli",
    "bin/ng.js",
    &[(22, 22, 3), (24, 15, 0), (26, 0, 0)]
);
/// Itself it supports much older versions, but their npm may not support the lockfile.
pub static CREATE_TAURI_APP: Package = package!(
    "create-tauri-app",
    "4.7.5",
    "create-tauri-app",
    "create-tauri-app.js",
    &[(20, 0, 0)]
);

pub fn home(base: &Path) -> PathBuf {
    base.join(HOME)
}

impl Package {
    /// The folder that it's installed in. `base` is DevLab's own.
    pub fn dir(&self, base: &Path) -> PathBuf {
        base.join(TOOLS).join(self.folder)
    }

    /// The arguments for `node`, to install it.
    pub fn install_args(&self, npm_cli: &Path) -> Vec<String> {
        let script = npm_cli.display().to_string();
        let args = INSTALL.iter().map(|arg| (*arg).to_string());
        std::iter::once(script).chain(args).collect()
    }

    /// The file that `node` runs.
    pub fn script(&self, base: &Path) -> PathBuf {
        let parts = self.name.split('/').chain(self.script.split('/'));
        let mut path = self.dir(base).join("node_modules");
        path.extend(parts);
        path
    }

    /// Packages in the lockfile, with the tool itself. Some are only for other systems.
    pub fn package_count(&self) -> usize {
        self.lockfile.matches("\"integrity\": ").count()
    }

    pub fn check_node(&self, version: &str) -> AppResult<()> {
        let mut numbers = version
            .split(['.', '-', '+'])
            .map_while(|part| part.parse::<u64>().ok());
        let mut next = || numbers.next().unwrap_or(0);
        let found = (next(), next(), next());
        let newest = self.node.last().is_some_and(|oldest| found.0 > oldest.0);
        let supported = self
            .node
            .iter()
            .any(|oldest| found.0 == oldest.0 && found >= *oldest);
        // A test version, such as 26.0.0-nightly, comes before the real one.
        if (newest || supported) && !version.contains('-') {
            return Ok(());
        }
        let needed: Vec<_> = self
            .node
            .iter()
            .map(|(major, minor, patch)| format!("{major}.{minor}.{patch}"))
            .collect();
        Err(AppError::invalid_input(format!(
            "{} doesn't support this version of Node.js.",
            self.name
        ))
        .with_detail(format!(
            "Found {version}. It needs one of these, or a later version of the same major version: {}. Newer major versions than the last one also work.",
            needed.join(", ")
        )))
    }

    /// Writes its lockfile to its own folder, where `npm ci` replaces what is installed.
    /// Anything unexpected there, such as an `.npmrc`, is refused.
    pub fn prepare(&self, base: &Path) -> AppResult<()> {
        let failed = |error| AppError::io("Couldn't prepare a folder for the tool.", &error);
        let dir = self.dir(base);
        fs::create_dir_all(&dir).map_err(failed)?;
        fs::create_dir_all(home(base)).map_err(failed)?;
        let refuse = |path: &Path| {
            Err(
                AppError::invalid_input("DevLab's folder for this tool was changed.")
                    .with_detail(path.display().to_string()),
            )
        };
        for dir in [&dir, &home(base)] {
            let parent = dir.parent().map(dunce::canonicalize).transpose();
            let expected = parent
                .map_err(failed)?
                .and_then(|parent| Some(parent.join(dir.file_name()?)));
            if Some(dunce::canonicalize(dir).map_err(failed)?) != expected {
                return refuse(dir); // a link
            }
        }
        for entry in fs::read_dir(&dir).map_err(failed)? {
            let entry = entry.map_err(failed)?;
            let kind = entry.file_type().map_err(failed)?;
            let name = entry.file_name();
            let expected = if name == "node_modules" {
                let real = dunce::canonicalize(entry.path()).map_err(failed)?;
                kind.is_dir() && real == dunce::canonicalize(&dir).map_err(failed)?.join(&name)
            } else {
                (name == PACKAGE_JSON || name == LOCKFILE) && kind.is_file()
            };
            if !expected {
                return refuse(&entry.path());
            }
        }
        for (name, text) in [(PACKAGE_JSON, self.package_json), (LOCKFILE, self.lockfile)] {
            replace(&dir.join(name), text).map_err(failed)?;
        }
        Ok(())
    }

    /// After `npm ci`: the file that will run has to be the installed one.
    pub fn check_installed(&self, base: &Path) -> AppResult<PathBuf> {
        let script = self.script(base);
        let dir = dunce::canonicalize(self.dir(base));
        let real = dunce::canonicalize(&script);
        match (dir, real) {
            (Ok(dir), Ok(real))
                if real.is_file() && crate::security::paths::is_within(&real, &dir) =>
            {
                Ok(script)
            }
            _ => Err(AppError::not_found("npm didn't install the tool.")
                .with_detail(script.display().to_string())),
        }
    }
}

/// Removes DevLab's own old file first, so a hard link to another file isn't written to.
fn replace(path: &Path, text: &str) -> std::io::Result<()> {
    use std::io::Write;
    match fs::remove_file(path) {
        Err(error) if error.kind() != ErrorKind::NotFound => return Err(error),
        _ => {}
    }
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)?;
    file.write_all(text.as_bytes())
}

#[cfg(test)]
#[path = "npm_tests.rs"]
mod tests;
