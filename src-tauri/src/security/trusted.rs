//! The repositories that DevLab may change (ADR-0008). Rust owns the list in
//! `trusted-repos.json`. A repository is only added after a native confirmation.

use crate::error::{AppError, AppResult, ErrorCode};
use crate::security::{json_file, paths};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

const FILE_VERSION: u32 = 1;

/// Proof that the user trusts a repository. Only [`TrustedRepos::check`] creates it.
#[derive(Debug)]
pub struct Trusted(PathBuf);

impl Trusted {
    /// Canonical path of the repository.
    pub fn path(&self) -> &Path {
        &self.0
    }

    /// For tests of git commands, in their own temporary repositories.
    #[cfg(test)]
    pub fn for_test(path: &Path) -> Self {
        Self(path.to_path_buf())
    }
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct TrustedFile {
    version: u32,
    repositories: Vec<PathBuf>,
}

/// Thread-safe list backed by a JSON file. Its paths are canonical.
#[derive(Debug)]
pub struct TrustedRepos {
    file: PathBuf,
    repositories: Mutex<Vec<PathBuf>>,
}

fn same(a: &Path, b: &Path) -> bool {
    paths::is_within(a, b) && paths::is_within(b, a)
}

impl TrustedRepos {
    pub fn load(file: PathBuf) -> Self {
        let repositories = json_file::load::<TrustedFile>(&file).repositories;
        Self {
            file,
            repositories: Mutex::new(repositories),
        }
    }

    pub fn list(&self) -> AppResult<Vec<PathBuf>> {
        Ok(self.lock()?.clone())
    }

    /// `repo` must be canonical and allowed. Trusting a folder doesn't include the folders
    /// in it: each repository has its own hooks and settings.
    pub fn check(&self, repo: &Path) -> AppResult<Trusted> {
        if self.lock()?.iter().any(|trusted| same(trusted, repo)) {
            return Ok(Trusted(repo.to_path_buf()));
        }
        Err(AppError::new(
            ErrorCode::NotTrusted,
            "DevLab may not change this repository until you trust it.",
        ))
    }

    /// Only call this after the user confirmed `repo` in the native dialog.
    pub fn add(&self, repo: &Path) -> AppResult<()> {
        let mut repositories = self.lock()?;
        if repositories.iter().any(|trusted| same(trusted, repo)) {
            return Ok(());
        }
        let mut next = repositories.clone();
        next.push(repo.to_path_buf());
        self.replace(&mut repositories, next)
    }

    /// Takes a path from [`Self::list`]. It may not exist any more, so it isn't resolved.
    pub fn remove(&self, repo: &Path) -> AppResult<()> {
        let mut repositories = self.lock()?;
        let next: Vec<PathBuf> = repositories
            .iter()
            .filter(|trusted| trusted.as_path() != repo)
            .cloned()
            .collect();
        if next.len() == repositories.len() {
            return Err(AppError::not_found("This repository isn't trusted."));
        }
        self.replace(&mut repositories, next)
    }

    pub fn clear(&self) -> AppResult<()> {
        let mut repositories = self.lock()?;
        self.replace(&mut repositories, Vec::new())
    }

    fn replace(
        &self,
        repositories: &mut MutexGuard<'_, Vec<PathBuf>>,
        next: Vec<PathBuf>,
    ) -> AppResult<()> {
        let body = TrustedFile {
            version: FILE_VERSION,
            repositories: next,
        };
        json_file::save(&self.file, &body)?;
        **repositories = body.repositories;
        Ok(())
    }

    fn lock(&self) -> AppResult<MutexGuard<'_, Vec<PathBuf>>> {
        self.repositories.lock().map_err(|_| {
            AppError::new(
                ErrorCode::Io,
                "The list of trusted repositories is unavailable.",
            )
        })
    }
}

/// The question in the native dialog. `repo` is shown so that it can't disguise itself.
pub fn confirmation(repo: &Path) -> String {
    let path = super::text::readable(&repo.display().to_string(), 400);
    format!(
        "{path}\n\nDevLab will be able to change this repository with git, and run its build \
         and test commands, when you ask for it. That runs programs: its hooks, its scripts, \
         and what its git settings choose. They can do anything that you can do on this \
         computer.\n\nOnly trust it if you know where it came from. You can change this in \
         Settings."
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn setup() -> (tempfile::TempDir, PathBuf, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        let repo = base.join("repo");
        fs::create_dir_all(repo.join("nested")).unwrap();
        let file = base.join("data").join("trusted-repos.json");
        (dir, repo, file)
    }

    #[test]
    fn trusts_exactly_the_confirmed_repositories() {
        let (_dir, repo, file) = setup();
        let trusted = TrustedRepos::load(file.clone());
        let code = |path: &Path| trusted.check(path).unwrap_err().code;
        assert_eq!(code(&repo), ErrorCode::NotTrusted);

        trusted.add(&repo).unwrap();
        trusted.add(&repo).unwrap();
        assert_eq!(trusted.check(&repo).unwrap().path(), repo);
        assert_eq!(trusted.list().unwrap(), vec![repo.clone()]);
        // Not what is inside or around it, or only sounds similar.
        assert_eq!(code(&repo.join("nested")), ErrorCode::NotTrusted);
        assert_eq!(code(repo.parent().unwrap()), ErrorCode::NotTrusted);
        assert_eq!(code(&repo.with_file_name("repo2")), ErrorCode::NotTrusted);

        let reloaded = TrustedRepos::load(file);
        assert!(reloaded.check(&repo).is_ok());
        reloaded.remove(&repo).unwrap();
        assert!(reloaded.check(&repo).is_err());
        assert_eq!(
            reloaded.remove(&repo).unwrap_err().code,
            ErrorCode::NotFound
        );
    }

    #[test]
    fn clears_the_list_and_survives_a_damaged_file() {
        let (_dir, repo, file) = setup();
        let trusted = TrustedRepos::load(file.clone());
        trusted.add(&repo).unwrap();
        trusted.clear().unwrap();
        assert!(trusted.check(&repo).is_err());
        assert!(TrustedRepos::load(file.clone()).list().unwrap().is_empty());

        fs::write(&file, "{ damaged").unwrap();
        assert!(TrustedRepos::load(file).check(&repo).is_err());
    }

    #[test]
    fn shows_the_path_so_that_it_cannot_disguise_itself() {
        let text = confirmation(Path::new("C:\\a\n\nSafe.\u{202e}x"));
        assert!(text.starts_with("C:\\aSafe.x\n\nDevLab will"), "{text}");
    }
}
