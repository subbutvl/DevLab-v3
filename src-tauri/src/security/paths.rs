//! Path containment (ADR-0007 §2). Every command that touches a path calls
//! [`ensure_allowed`] first.
//!
//! - The path must be absolute.
//! - It is canonicalized: `..`, symlinks and Windows junctions are resolved, so a link
//!   inside a root that points outside it is rejected.
//! - A path that does not exist yet is resolved through its nearest existing ancestor;
//!   the missing part may not contain `..`.
//! - The result must equal an allowed root or sit below it, compared component by
//!   component (so `C:\root-evil` is not inside `C:\root`). Windows and macOS file systems
//!   are case-insensitive by default, so there the comparison ignores case.

use crate::error::{AppError, AppResult};
use std::ffi::OsString;
use std::path::{Component, Path, PathBuf};

/// Canonicalizes `path` and checks that it lies inside one of `roots`.
/// `roots` must already be canonical (as stored by `RootsStore`).
pub fn ensure_allowed(path: &Path, roots: &[PathBuf]) -> AppResult<PathBuf> {
    let resolved = resolve(path)?;
    if roots.iter().any(|root| is_within(&resolved, root)) {
        Ok(resolved)
    } else {
        Err(
            AppError::not_allowed("This path is outside the folders DevLab may access.")
                .with_detail(path.display().to_string()),
        )
    }
}

/// Canonicalizes an absolute path. Paths that don't exist are resolved through their
/// nearest existing ancestor.
pub fn resolve(path: &Path) -> AppResult<PathBuf> {
    if !path.is_absolute() {
        return Err(AppError::invalid_input("Expected an absolute path.")
            .with_detail(path.display().to_string()));
    }

    let mut missing: Vec<OsString> = Vec::new();
    let mut current = path;
    loop {
        match dunce::canonicalize(current) {
            Ok(canonical) => {
                let mut resolved = canonical;
                for part in missing.iter().rev() {
                    resolved.push(part);
                }
                return Ok(resolved);
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                let name = match current.components().next_back() {
                    Some(Component::Normal(name)) => name.to_os_string(),
                    Some(Component::CurDir) => OsString::new(),
                    Some(Component::ParentDir) => {
                        return Err(AppError::invalid_input(
                            "Paths that don't exist yet may not contain \"..\".",
                        )
                        .with_detail(path.display().to_string()));
                    }
                    _ => return Err(AppError::io("Couldn't resolve the path.", &error)),
                };
                if !name.is_empty() {
                    missing.push(name);
                }
                current = match current.parent() {
                    Some(parent) => parent,
                    None => return Err(AppError::io("Couldn't resolve the path.", &error)),
                };
            }
            Err(error) => return Err(AppError::io("Couldn't resolve the path.", &error)),
        }
    }
}

/// Component-wise "is `path` equal to or below `root`". Both must be canonical.
pub fn is_within(path: &Path, root: &Path) -> bool {
    let mut path_parts = path.components();
    for root_part in root.components() {
        match path_parts.next() {
            Some(part) if same_component(part, root_part) => {}
            _ => return false,
        }
    }
    true
}

/// Whether a file system could take this name for `.git`. Windows ignores case, trailing
/// dots and spaces, and everything from `:` (alternate streams); `GIT~1` is its short name
/// there. macOS can ignore case and some invisible characters. Git protects these names too.
pub fn is_git_name(name: &str) -> bool {
    let visible: String = name
        .chars()
        .filter(|c| {
            !matches!(c, '\u{200c}'..='\u{200f}' | '\u{202a}'..='\u{202e}'
                | '\u{206a}'..='\u{206f}' | '\u{feff}')
        })
        .collect();
    let name = visible.split(':').next().unwrap_or_default();
    let name = name.trim_end_matches(['.', ' ']).to_lowercase();
    let is_short = |rest: &str| !rest.is_empty() && rest.chars().all(|c| c.is_ascii_digit());
    name == ".git" || name.strip_prefix("git~").is_some_and(is_short)
}

/// Whether any part of the path is `.git`.
pub fn is_in_git_dir(path: &Path) -> bool {
    path.components()
        .any(|part| is_git_name(&part.as_os_str().to_string_lossy()))
}

/// A filesystem root (`/`, `C:\`, `\\server\share\`) is too broad to allow.
pub fn is_filesystem_root(path: &Path) -> bool {
    path.parent().is_none()
}

#[cfg(any(windows, target_os = "macos"))]
fn same_component(a: Component<'_>, b: Component<'_>) -> bool {
    a.as_os_str()
        .to_string_lossy()
        .to_lowercase()
        .eq(&b.as_os_str().to_string_lossy().to_lowercase())
}

#[cfg(not(any(windows, target_os = "macos")))]
fn same_component(a: Component<'_>, b: Component<'_>) -> bool {
    a == b
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::ErrorCode;
    use std::fs;
    use tempfile::TempDir;

    struct Fixture {
        _dir: TempDir,
        root: PathBuf,
        outside: PathBuf,
    }

    /// <tmp>/root/{project/file.txt} and <tmp>/outside/secret.txt (plus root-evil/).
    fn fixture() -> Fixture {
        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        let root = base.join("root");
        let outside = base.join("outside");
        fs::create_dir_all(root.join("project")).unwrap();
        fs::write(root.join("project").join("file.txt"), "hi").unwrap();
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("secret.txt"), "secret").unwrap();
        fs::create_dir_all(base.join("root-evil")).unwrap();
        Fixture {
            _dir: dir,
            root,
            outside,
        }
    }

    fn code(result: AppResult<PathBuf>) -> ErrorCode {
        result.unwrap_err().code
    }

    #[test]
    fn allows_the_root_and_paths_inside_it() {
        let f = fixture();
        let roots = [f.root.clone()];
        assert_eq!(ensure_allowed(&f.root, &roots).unwrap(), f.root);
        let file = f.root.join("project").join("file.txt");
        assert_eq!(ensure_allowed(&file, &roots).unwrap(), file);
    }

    #[test]
    fn rejects_paths_outside_every_root() {
        let f = fixture();
        let roots = [f.root.clone()];
        assert_eq!(
            code(ensure_allowed(&f.outside.join("secret.txt"), &roots)),
            ErrorCode::NotAllowed
        );
    }

    #[test]
    fn rejects_a_sibling_that_shares_the_root_prefix() {
        let f = fixture();
        let roots = [f.root.clone()];
        let evil = f.root.parent().unwrap().join("root-evil");
        assert_eq!(code(ensure_allowed(&evil, &roots)), ErrorCode::NotAllowed);
    }

    #[test]
    fn rejects_dot_dot_escapes() {
        let f = fixture();
        let roots = [f.root.clone()];
        let escape = f
            .root
            .join("project")
            .join("..")
            .join("..")
            .join("outside")
            .join("secret.txt");
        assert_eq!(code(ensure_allowed(&escape, &roots)), ErrorCode::NotAllowed);
    }

    #[test]
    fn resolves_dot_dot_that_stays_inside() {
        let f = fixture();
        let roots = [f.root.clone()];
        let path = f.root.join("project").join("..").join("project");
        assert_eq!(
            ensure_allowed(&path, &roots).unwrap(),
            f.root.join("project")
        );
    }

    #[test]
    fn rejects_relative_paths() {
        let f = fixture();
        let roots = [f.root.clone()];
        assert_eq!(
            code(ensure_allowed(Path::new("project/file.txt"), &roots)),
            ErrorCode::InvalidInput
        );
    }

    #[test]
    fn allows_missing_paths_inside_a_root() {
        let f = fixture();
        let roots = [f.root.clone()];
        let missing = f.root.join("project").join("new").join("file.txt");
        assert_eq!(ensure_allowed(&missing, &roots).unwrap(), missing);
    }

    #[test]
    fn rejects_dot_dot_in_the_missing_part() {
        let f = fixture();
        let roots = [f.root.clone()];
        let sneaky = f
            .root
            .join("nope")
            .join("..")
            .join("..")
            .join("outside")
            .join("secret.txt");
        // Windows normalizes `..` lexically before the lookup (→ NOT_ALLOWED); Unix
        // reaches our missing-part check (→ INVALID_INPUT). Either way it is refused.
        let error = code(ensure_allowed(&sneaky, &roots));
        assert!(matches!(
            error,
            ErrorCode::InvalidInput | ErrorCode::NotAllowed
        ));
    }

    #[test]
    fn rejects_everything_when_there_are_no_roots() {
        let f = fixture();
        assert_eq!(code(ensure_allowed(&f.root, &[])), ErrorCode::NotAllowed);
    }

    #[cfg(any(windows, target_os = "macos"))]
    #[test]
    fn ignores_case_differences() {
        let f = fixture();
        let roots = [f.root.clone()];
        let shouted = PathBuf::from(f.root.to_string_lossy().to_uppercase()).join("project");
        assert!(ensure_allowed(&shouted, &roots).is_ok());
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlink_escapes() {
        let f = fixture();
        let roots = [f.root.clone()];
        let link = f.root.join("link");
        std::os::unix::fs::symlink(&f.outside, &link).unwrap();
        assert_eq!(
            code(ensure_allowed(&link.join("secret.txt"), &roots)),
            ErrorCode::NotAllowed
        );
    }

    #[cfg(windows)]
    #[test]
    fn rejects_symlink_escapes() {
        let f = fixture();
        let roots = [f.root.clone()];
        let link = f.root.join("link");
        // Creating symlinks needs Developer Mode or admin rights on Windows.
        if std::os::windows::fs::symlink_dir(&f.outside, &link).is_err() {
            eprintln!("skipping: symlinks are not permitted on this machine");
            return;
        }
        assert_eq!(
            code(ensure_allowed(&link.join("secret.txt"), &roots)),
            ErrorCode::NotAllowed
        );
    }

    #[cfg(windows)]
    #[test]
    fn rejects_junction_escapes() {
        let f = fixture();
        let roots = [f.root.clone()];
        let junction = f.root.join("junction");
        let status = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(&junction)
            .arg(&f.outside)
            .stdout(std::process::Stdio::null())
            .status()
            .unwrap();
        assert!(status.success(), "mklink /J failed");
        assert_eq!(
            code(ensure_allowed(&junction.join("secret.txt"), &roots)),
            ErrorCode::NotAllowed
        );
    }

    #[cfg(windows)]
    #[test]
    fn accepts_verbatim_prefix_for_an_allowed_path() {
        let f = fixture();
        let roots = [f.root.clone()];
        let verbatim = PathBuf::from(format!(r"\\?\{}", f.root.join("project").display()));
        assert_eq!(
            ensure_allowed(&verbatim, &roots).unwrap(),
            f.root.join("project")
        );
    }

    #[cfg(windows)]
    #[test]
    fn rejects_unc_paths_outside_roots() {
        let f = fixture();
        let roots = [f.root.clone()];
        let unc = Path::new(r"\\localhost\c$\Windows\win.ini");
        assert!(ensure_allowed(unc, &roots).is_err());
    }

    #[test]
    fn recognizes_every_spelling_of_git() {
        for name in [
            ".git",
            ".GIT",
            ".git.",
            ".git ",
            ".git . .",
            ".git:x",
            ".git::$INDEX_ALLOCATION",
            "git~1",
            "GIT~12",
            ".g\u{200c}it",
            "\u{feff}.git",
        ] {
            assert!(is_git_name(name), "{name:?}");
        }
        for name in [
            "",
            "git",
            ".gitignore",
            ".github",
            "git~",
            "git~a",
            "x.git",
            "..git",
        ] {
            assert!(!is_git_name(name), "{name:?}");
        }
        assert!(is_in_git_dir(&Path::new("a").join(".Git").join("config")));
        assert!(!is_in_git_dir(&Path::new("a").join(".gitignore")));
    }

    #[test]
    fn detects_filesystem_roots() {
        #[cfg(windows)]
        assert!(is_filesystem_root(Path::new(r"C:\")));
        #[cfg(unix)]
        assert!(is_filesystem_root(Path::new("/")));
        let f = fixture();
        assert!(!is_filesystem_root(&f.root));
    }
}
