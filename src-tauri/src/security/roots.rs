//! The scan-root allowlist (ADR-0004, ADR-0007 §1). Rust owns it in `roots.json` in the
//! app data folder; the webview can only add a root through the native folder picker
//! (`roots_add`), never by sending a path.

use crate::error::{AppError, AppResult};
use crate::security::paths;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Root {
    pub id: String,
    /// Canonical absolute path.
    pub path: PathBuf,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct RootsFile {
    version: u32,
    roots: Vec<Root>,
}

const FILE_VERSION: u32 = 1;

/// Thread-safe allowlist backed by a JSON file.
pub struct RootsStore {
    file: PathBuf,
    roots: Mutex<Vec<Root>>,
}

impl RootsStore {
    /// Loads `file`. A missing file means no roots. An unreadable or corrupt file is moved
    /// aside to `roots.json.corrupt` so the app still starts (with no roots).
    pub fn load(file: PathBuf) -> Self {
        let roots = match fs::read_to_string(&file) {
            Ok(text) => match serde_json::from_str::<RootsFile>(&text) {
                Ok(parsed) => parsed.roots,
                Err(error) => {
                    eprintln!("roots.json is corrupt ({error}); starting with no roots");
                    let _ = fs::rename(&file, file.with_extension("json.corrupt"));
                    Vec::new()
                }
            },
            Err(_) => Vec::new(),
        };
        Self {
            file,
            roots: Mutex::new(roots),
        }
    }

    pub fn list(&self) -> AppResult<Vec<Root>> {
        Ok(self.lock()?.clone())
    }

    /// Canonical paths of all roots, for [`paths::ensure_allowed`].
    pub fn allowed_paths(&self) -> AppResult<Vec<PathBuf>> {
        Ok(self.lock()?.iter().map(|root| root.path.clone()).collect())
    }

    pub fn get(&self, id: &str) -> AppResult<Root> {
        self.lock()?
            .iter()
            .find(|root| root.id == id)
            .cloned()
            .ok_or_else(|| AppError::not_found("No scan root with this id.").with_detail(id))
    }

    /// Adds a folder chosen in the native picker. Adding the same folder twice returns the
    /// existing root.
    pub fn add(&self, folder: &Path) -> AppResult<Root> {
        let canonical = paths::resolve(folder)?;
        if !canonical.is_dir() {
            return Err(AppError::invalid_input("Choose a folder, not a file.")
                .with_detail(canonical.display().to_string()));
        }
        if paths::is_filesystem_root(&canonical) {
            return Err(AppError::invalid_input(
                "Choose a folder inside a drive, not the whole drive.",
            )
            .with_detail(canonical.display().to_string()));
        }

        let mut roots = self.lock()?;
        if let Some(existing) = roots.iter().find(|root| {
            paths::is_within(&canonical, &root.path) && paths::is_within(&root.path, &canonical)
        }) {
            return Ok(existing.clone());
        }

        let root = Root {
            id: uuid::Uuid::new_v4().to_string(),
            path: canonical,
        };
        let mut next = roots.clone();
        next.push(root.clone());
        self.save(&next)?;
        *roots = next;
        Ok(root)
    }

    /// Removes a root. Returns NOT_FOUND for an unknown id.
    pub fn remove(&self, id: &str) -> AppResult<()> {
        let mut roots = self.lock()?;
        let next: Vec<Root> = roots.iter().filter(|root| root.id != id).cloned().collect();
        if next.len() == roots.len() {
            return Err(AppError::not_found("No scan root with this id.").with_detail(id));
        }
        self.save(&next)?;
        *roots = next;
        Ok(())
    }

    fn lock(&self) -> AppResult<std::sync::MutexGuard<'_, Vec<Root>>> {
        self.roots
            .lock()
            .map_err(|_| AppError::new(crate::error::ErrorCode::Io, "Root list is unavailable."))
    }

    /// Writes to a temp file, then renames over the old one.
    fn save(&self, roots: &[Root]) -> AppResult<()> {
        if let Some(dir) = self.file.parent() {
            fs::create_dir_all(dir)
                .map_err(|e| AppError::io("Couldn't create the app data folder.", &e))?;
        }
        let body = RootsFile {
            version: FILE_VERSION,
            roots: roots.to_vec(),
        };
        let json = serde_json::to_string_pretty(&body).map_err(|e| {
            AppError::new(crate::error::ErrorCode::Io, "Couldn't save scan roots.")
                .with_detail(e.to_string())
        })?;
        let temp = self.file.with_extension("json.tmp");
        fs::write(&temp, json).map_err(|e| AppError::io("Couldn't save scan roots.", &e))?;
        fs::rename(&temp, &self.file).map_err(|e| AppError::io("Couldn't save scan roots.", &e))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::ErrorCode;

    fn setup() -> (tempfile::TempDir, PathBuf, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        let folder = base.join("projects");
        fs::create_dir_all(&folder).unwrap();
        let file = base.join("data").join("roots.json");
        (dir, folder, file)
    }

    #[test]
    fn adds_lists_and_persists_roots() {
        let (_dir, folder, file) = setup();
        let store = RootsStore::load(file.clone());
        let root = store.add(&folder).unwrap();
        assert_eq!(root.path, folder);

        let reloaded = RootsStore::load(file);
        assert_eq!(reloaded.list().unwrap(), vec![root.clone()]);
        assert_eq!(reloaded.get(&root.id).unwrap(), root);
    }

    #[test]
    fn adding_the_same_folder_twice_returns_the_existing_root() {
        let (_dir, folder, file) = setup();
        let store = RootsStore::load(file);
        let first = store.add(&folder).unwrap();
        let again = store.add(&folder.join(".")).unwrap();
        assert_eq!(first, again);
        assert_eq!(store.list().unwrap().len(), 1);
    }

    #[test]
    fn removes_roots() {
        let (_dir, folder, file) = setup();
        let store = RootsStore::load(file.clone());
        let root = store.add(&folder).unwrap();
        store.remove(&root.id).unwrap();
        assert!(store.list().unwrap().is_empty());
        assert!(RootsStore::load(file).list().unwrap().is_empty());
        assert_eq!(
            store.remove(&root.id).unwrap_err().code,
            ErrorCode::NotFound
        );
    }

    #[test]
    fn rejects_files_and_filesystem_roots() {
        let (_dir, folder, file) = setup();
        let store = RootsStore::load(file);
        let not_a_dir = folder.join("a.txt");
        fs::write(&not_a_dir, "x").unwrap();
        assert_eq!(
            store.add(&not_a_dir).unwrap_err().code,
            ErrorCode::InvalidInput
        );

        let drive = folder.ancestors().last().unwrap().to_path_buf();
        assert_eq!(store.add(&drive).unwrap_err().code, ErrorCode::InvalidInput);
    }

    #[test]
    fn moves_a_corrupt_file_aside() {
        let (_dir, _folder, file) = setup();
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(&file, "{ not json").unwrap();
        let store = RootsStore::load(file.clone());
        assert!(store.list().unwrap().is_empty());
        assert!(file.with_extension("json.corrupt").exists());
    }

    #[test]
    fn unknown_ids_are_not_found() {
        let (_dir, _folder, file) = setup();
        let store = RootsStore::load(file);
        assert_eq!(store.get("nope").unwrap_err().code, ErrorCode::NotFound);
    }
}
