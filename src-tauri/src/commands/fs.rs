//! Read-only file access inside allowed roots: `fs_read_text`, `fs_stat`.

use crate::error::{AppError, AppResult};
use crate::security::paths::{ensure_allowed, is_in_git_dir};
use crate::security::roots::RootsStore;
use serde::Serialize;
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// The one place this limit lives (docs/LEGACY-NOTES.md: "one limit per operation").
pub const MAX_READ_BYTES: u64 = 1024 * 1024;
pub const MAX_STAT_PATHS: usize = 2_000;

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TextFile {
    pub path: PathBuf,
    pub content: String,
    /// True when the file is larger than `maxBytes` and only the start was read.
    pub truncated: bool,
    pub size_bytes: u64,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PathStat {
    /// The path as requested, so callers can match results to inputs.
    pub path: String,
    pub exists: bool,
    pub is_dir: bool,
    pub is_file: bool,
    pub size_bytes: Option<u64>,
    /// Milliseconds since the Unix epoch; converted to ISO 8601 in `src/lib/ipc`.
    pub modified_ms: Option<u64>,
}

pub fn read_text(path: &Path, max_bytes: u64, roots: &[PathBuf]) -> AppResult<TextFile> {
    if max_bytes == 0 || max_bytes > MAX_READ_BYTES {
        return Err(AppError::invalid_input(format!(
            "maxBytes must be between 1 and {MAX_READ_BYTES}."
        )));
    }
    let path = ensure_allowed(path, roots)?;
    // `.git/config` can hold credentials. Checked after links are resolved.
    if is_in_git_dir(&path) {
        return Err(
            AppError::not_allowed("DevLab doesn't open git's own files.")
                .with_detail(path.display().to_string()),
        );
    }
    let metadata = fs::metadata(&path).map_err(|e| AppError::io("Couldn't read the file.", &e))?;
    if !metadata.is_file() {
        return Err(AppError::invalid_input("This path is not a file.")
            .with_detail(path.display().to_string()));
    }

    let mut bytes = Vec::new();
    File::open(&path)
        .and_then(|file| file.take(max_bytes).read_to_end(&mut bytes))
        .map_err(|e| AppError::io("Couldn't read the file.", &e))?;
    let truncated = metadata.len() > bytes.len() as u64;

    let content = decode_utf8(bytes, truncated).ok_or_else(|| {
        AppError::invalid_input("This file is not UTF-8 text.")
            .with_detail(path.display().to_string())
    })?;

    Ok(TextFile {
        path,
        content,
        truncated,
        size_bytes: metadata.len(),
    })
}

/// Decodes UTF-8, dropping a BOM. A truncated read may cut a character in half; up to
/// three trailing bytes of an incomplete sequence are dropped in that case.
fn decode_utf8(mut bytes: Vec<u8>, truncated: bool) -> Option<String> {
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        bytes.drain(..3);
    }
    match String::from_utf8(bytes) {
        Ok(text) => Some(text),
        Err(error) => {
            let utf8 = error.utf8_error();
            let valid = utf8.valid_up_to();
            let bytes = error.into_bytes();
            // `error_len() == None` means "unexpected end of input".
            if truncated && utf8.error_len().is_none() && bytes.len() - valid <= 3 {
                String::from_utf8(bytes[..valid].to_vec()).ok()
            } else {
                None
            }
        }
    }
}

pub fn stat(paths: &[String], roots: &[PathBuf]) -> AppResult<Vec<PathStat>> {
    if paths.len() > MAX_STAT_PATHS {
        return Err(AppError::invalid_input(format!(
            "Send at most {MAX_STAT_PATHS} paths."
        )));
    }
    paths
        .iter()
        .map(|raw| {
            let resolved = ensure_allowed(Path::new(raw), roots)?;
            Ok(match fs::metadata(&resolved) {
                Ok(metadata) => PathStat {
                    path: raw.clone(),
                    exists: true,
                    is_dir: metadata.is_dir(),
                    is_file: metadata.is_file(),
                    size_bytes: metadata.is_file().then_some(metadata.len()),
                    modified_ms: metadata.modified().ok().and_then(to_ms),
                },
                Err(_) => PathStat {
                    path: raw.clone(),
                    exists: false,
                    is_dir: false,
                    is_file: false,
                    size_bytes: None,
                    modified_ms: None,
                },
            })
        })
        .collect()
}

fn to_ms(time: SystemTime) -> Option<u64> {
    u64::try_from(time.duration_since(UNIX_EPOCH).ok()?.as_millis()).ok()
}

#[tauri::command]
pub fn fs_read_text(
    roots: tauri::State<'_, RootsStore>,
    path: String,
    max_bytes: u64,
) -> AppResult<TextFile> {
    read_text(Path::new(&path), max_bytes, &roots.allowed_paths()?)
}

#[tauri::command]
pub fn fs_stat(
    roots: tauri::State<'_, RootsStore>,
    paths: Vec<String>,
) -> AppResult<Vec<PathStat>> {
    stat(&paths, &roots.allowed_paths()?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::ErrorCode;

    fn setup() -> (tempfile::TempDir, PathBuf, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        let root = base.join("root");
        fs::create_dir_all(&root).unwrap();
        fs::write(base.join("secret.txt"), "secret").unwrap();
        (dir, base, root)
    }

    #[test]
    fn reads_a_text_file_inside_a_root() {
        let (_d, _base, root) = setup();
        fs::write(root.join("README.md"), "\u{FEFF}# Hello").unwrap();
        let file = read_text(&root.join("README.md"), 1024, std::slice::from_ref(&root)).unwrap();
        assert_eq!(file.content, "# Hello");
        assert!(!file.truncated);
        assert_eq!(file.size_bytes, 10);
    }

    #[test]
    fn truncates_at_max_bytes_without_splitting_characters() {
        let (_d, _base, root) = setup();
        fs::write(root.join("a.txt"), "abé").unwrap(); // é is 2 bytes
        let file = read_text(&root.join("a.txt"), 3, std::slice::from_ref(&root)).unwrap();
        assert_eq!(file.content, "ab");
        assert!(file.truncated);
    }

    #[test]
    fn refuses_files_outside_roots() {
        let (_d, base, root) = setup();
        let error = read_text(&base.join("secret.txt"), 1024, &[root]).unwrap_err();
        assert_eq!(error.code, ErrorCode::NotAllowed);
    }

    #[test]
    fn never_reads_git_files() {
        let (_d, _base, root) = setup();
        fs::create_dir_all(root.join("app").join(".git")).unwrap();
        let config = root.join("app").join(".git").join("config");
        fs::write(&config, "url = https://user:token@example.com").unwrap();
        let upper = root.join("app").join(".GIT").join("config");
        for path in [config, upper] {
            let error = read_text(&path, 1024, std::slice::from_ref(&root)).unwrap_err();
            assert_eq!(error.code, ErrorCode::NotAllowed, "{path:?}");
        }
    }

    #[test]
    fn refuses_dot_dot_escapes() {
        let (_d, _base, root) = setup();
        let escape = root.join("..").join("secret.txt");
        let error = read_text(&escape, 1024, &[root]).unwrap_err();
        assert_eq!(error.code, ErrorCode::NotAllowed);
    }

    #[test]
    fn enforces_the_size_limit() {
        let (_d, _base, root) = setup();
        fs::write(root.join("a.txt"), "x").unwrap();
        for bad in [0, MAX_READ_BYTES + 1] {
            let error =
                read_text(&root.join("a.txt"), bad, std::slice::from_ref(&root)).unwrap_err();
            assert_eq!(error.code, ErrorCode::InvalidInput);
        }
    }

    #[test]
    fn rejects_folders_binary_and_missing_files() {
        let (_d, _base, root) = setup();
        fs::write(root.join("bin.dat"), [0xFF, 0xFE, 0x00, 0x81]).unwrap();
        let roots = [root.clone()];
        assert_eq!(
            read_text(&root, 10, &roots).unwrap_err().code,
            ErrorCode::InvalidInput
        );
        assert_eq!(
            read_text(&root.join("bin.dat"), 10, &roots)
                .unwrap_err()
                .code,
            ErrorCode::InvalidInput
        );
        assert_eq!(
            read_text(&root.join("nope.txt"), 10, &roots)
                .unwrap_err()
                .code,
            ErrorCode::NotFound
        );
    }

    #[test]
    fn stats_existing_and_missing_paths() {
        let (_d, _base, root) = setup();
        fs::write(root.join("a.txt"), "abc").unwrap();
        let a = root.join("a.txt").display().to_string();
        let gone = root.join("gone").display().to_string();
        let dir = root.display().to_string();
        let result = stat(&[a.clone(), gone.clone(), dir], std::slice::from_ref(&root)).unwrap();

        assert_eq!(result[0].path, a);
        assert!(result[0].exists && result[0].is_file);
        assert_eq!(result[0].size_bytes, Some(3));
        assert!(result[0].modified_ms.is_some());
        assert_eq!(result[1].path, gone);
        assert!(!result[1].exists);
        assert!(result[2].is_dir);
        assert_eq!(result[2].size_bytes, None);
    }

    #[test]
    fn stat_refuses_any_path_outside_roots() {
        let (_d, base, root) = setup();
        let inside = root.display().to_string();
        let outside = base.join("secret.txt").display().to_string();
        let error = stat(&[inside, outside], &[root]).unwrap_err();
        assert_eq!(error.code, ErrorCode::NotAllowed);
    }

    #[test]
    fn stat_limits_the_batch_size() {
        let (_d, _base, root) = setup();
        let many = vec![root.display().to_string(); MAX_STAT_PATHS + 1];
        assert_eq!(
            stat(&many, &[root]).unwrap_err().code,
            ErrorCode::InvalidInput
        );
    }
}
