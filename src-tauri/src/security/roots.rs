//! The scan-root allowlist (ADR-0004, ADR-0007 §1). Rust owns it in `roots.json` in the
//! app data folder; the webview can only add a root through the native folder picker
//! (`roots_add`), never by sending a path.

use crate::error::{AppError, AppResult};
use crate::security::{json_file, paths};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Root {
    pub id: String,
    /// Canonical absolute path.
    pub path: PathBuf,
}

/// A folder inside a root.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Location {
    /// The innermost root that contains the folder.
    pub root_id: String,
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
        let roots = json_file::load::<RootsFile>(&file).roots;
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

    /// Finds the root that contains a folder. Links are followed first, so one that leads
    /// out of the roots is refused.
    pub fn locate(&self, folder: &Path) -> AppResult<Location> {
        let path = paths::resolve(folder)?;
        let root_id = self
            .lock()?
            .iter()
            .filter(|root| paths::is_within(&path, &root.path))
            .max_by_key(|root| root.path.components().count())
            .map(|root| root.id.clone())
            .ok_or_else(|| {
                AppError::not_allowed(
                    "Choose a folder inside one of your scan roots. You can add one in Settings.",
                )
                .with_detail(path.display().to_string())
            })?;
        if !path.is_dir() {
            return Err(AppError::invalid_input("Choose a folder, not a file.")
                .with_detail(path.display().to_string()));
        }
        Ok(Location { root_id, path })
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

    /// Removes every root.
    pub fn clear(&self) -> AppResult<()> {
        let mut roots = self.lock()?;
        self.save(&[])?;
        roots.clear();
        Ok(())
    }

    fn lock(&self) -> AppResult<std::sync::MutexGuard<'_, Vec<Root>>> {
        self.roots
            .lock()
            .map_err(|_| AppError::new(crate::error::ErrorCode::Io, "Root list is unavailable."))
    }

    fn save(&self, roots: &[Root]) -> AppResult<()> {
        let body = RootsFile {
            version: FILE_VERSION,
            roots: roots.to_vec(),
        };
        json_file::save(&self.file, &body)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::ErrorCode;
    use std::fs;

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
    fn clears_every_root() {
        let (_dir, folder, file) = setup();
        let store = RootsStore::load(file.clone());
        store.add(&folder).unwrap();
        store.clear().unwrap();
        assert!(store.allowed_paths().unwrap().is_empty());
        assert!(RootsStore::load(file).list().unwrap().is_empty());
    }

    #[test]
    fn locates_a_folder_in_its_innermost_root() {
        let (_dir, folder, file) = setup();
        let inner = folder.join("clients");
        let project = inner.join("app");
        fs::create_dir_all(&project).unwrap();
        fs::create_dir_all(folder.join("other")).unwrap();
        let store = RootsStore::load(file);
        let outer_root = store.add(&folder).unwrap();
        let inner_root = store.add(&inner).unwrap();

        let found = store.locate(&project.join("..").join("app")).unwrap();
        assert_eq!((found.root_id, found.path), (inner_root.id, project));
        let found = store.locate(&folder.join("other")).unwrap();
        assert_eq!(found.root_id, outer_root.id);
    }

    #[test]
    fn locates_only_existing_folders_inside_a_root() {
        let (_dir, folder, file) = setup();
        fs::write(folder.join("a.txt"), "x").unwrap();
        let outside = folder.parent().unwrap().join("projects-other");
        fs::create_dir_all(&outside).unwrap();
        let link = folder.join("link");
        #[cfg(unix)]
        std::os::unix::fs::symlink(&outside, &link).unwrap();
        #[cfg(windows)]
        assert!(std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(&link)
            .arg(&outside)
            .stdout(std::process::Stdio::null())
            .status()
            .unwrap()
            .success());
        let store = RootsStore::load(file);
        store.add(&folder).unwrap();

        for (path, code) in [
            (outside, ErrorCode::NotAllowed),
            (
                folder.join("..").join("projects-other"),
                ErrorCode::NotAllowed,
            ),
            (link, ErrorCode::NotAllowed),
            (folder.join("a.txt"), ErrorCode::InvalidInput),
            (folder.join("gone"), ErrorCode::InvalidInput),
        ] {
            assert_eq!(store.locate(&path).unwrap_err().code, code, "{path:?}");
        }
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
