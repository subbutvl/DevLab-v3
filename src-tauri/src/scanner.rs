//! Finds project folders under a scan root (docs/ARCHITECTURE.md → Scanning).
//!
//! Boundary rules, in order:
//! 1. A folder containing `.git` is a project.
//! 2. Otherwise a folder containing any provider marker is a project.
//! 3. Otherwise a folder with both a `frontend/` and a `backend/` sub-folder is one
//!    full-stack project (docs/LEGACY-NOTES.md).
//! 4. Below a project, marker files are collected up to two folder levels deep
//!    (`frontend/package.json`, `backend/Api/Api.csproj`); they belong to that project.
//! 5. A repository (`.git`) nested more than two levels inside a project is a separate
//!    project. Shallower ones (submodules) belong to the outer project.
//!
//! Hidden folders, the built-in skip list and the caller's `skip_dirs` are never entered,
//! and symlinks / junctions are never followed. The markers themselves come from the
//! TypeScript stack providers, so this file stays stack-agnostic.

use crate::error::{AppError, AppResult};
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::UNIX_EPOCH;

/// Always skipped, whatever the providers send (docs/LEGACY-NOTES.md).
const DEFAULT_SKIP_DIRS: &[&str] = &[
    "node_modules",
    ".git",
    ".svn",
    ".hg",
    "dist",
    "build",
    "out",
    ".next",
    ".nuxt",
    ".turbo",
    ".cache",
    ".vite",
    ".parcel-cache",
    ".yarn",
    "coverage",
    ".idea",
    ".vscode",
    ".vs",
    "bin",
    "obj",
    "target",
];

pub const MAX_DEPTH_LIMIT: u32 = 8;
const MAX_MARKERS: usize = 128;
const MAX_SKIP_DIRS: usize = 256;
/// How deep below a project folder markers are collected.
const MARKER_DEPTH: u32 = 2;
/// Bounds the marker walk inside one project.
const MARKER_WALK_ENTRY_LIMIT: usize = 5_000;
const PROGRESS_EVERY_DIRS: usize = 250;

#[derive(Debug, Clone)]
pub struct ScanOptions {
    pub max_depth: u32,
    pub markers: Vec<String>,
    pub skip_dirs: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanCandidate {
    pub root_id: String,
    pub path: PathBuf,
    /// Relative paths with `/` separators, sorted, e.g. `["frontend/package.json"]`.
    pub markers_found: Vec<String>,
    pub has_git: bool,
    /// Milliseconds since the Unix epoch; converted to ISO 8601 in `src/lib/ipc`.
    pub dir_mtime_ms: Option<u64>,
}

#[derive(Debug, Default)]
pub struct RootScan {
    pub candidates: Vec<ScanCandidate>,
    pub dirs_visited: usize,
    pub cancelled: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum Marker {
    /// A file name, possibly with `*` wildcards (`*.csproj`). Matches at any collected depth.
    Name(String),
    /// A relative path (`src-tauri/tauri.conf.json`). Matches that path below the project
    /// folder or below one of its sub-folders.
    Path(String),
}

/// Folders that are never entered: hidden ones, the built-in list and the caller's.
/// Names ignore case, and `*` matches any characters.
pub struct SkipDirs(Vec<String>);

impl SkipDirs {
    pub fn new(extra: &[String]) -> AppResult<Self> {
        if extra.len() > MAX_SKIP_DIRS {
            return Err(AppError::invalid_input(format!(
                "Send at most {MAX_SKIP_DIRS} folders to skip."
            )));
        }
        let mut names: Vec<String> = DEFAULT_SKIP_DIRS.iter().map(|s| s.to_lowercase()).collect();
        for dir in extra {
            let matches_everything = dir.chars().all(|c| c == '*');
            if matches_everything || dir.contains(['/', '\\']) || dir == ".." {
                return Err(
                    AppError::invalid_input("Skip folders must be plain folder names.")
                        .with_detail(dir.clone()),
                );
            }
            names.push(dir.to_lowercase());
        }
        Ok(Self(names))
    }

    pub fn skips(&self, name: &str) -> bool {
        name.starts_with('.') || self.lists(name)
    }

    /// Unlike [`Self::skips`], not every hidden name.
    pub fn lists(&self, name: &str) -> bool {
        self.0.iter().any(|pattern| glob_match(pattern, name))
    }
}

/// Validated, ready-to-use options.
pub struct Matcher {
    max_depth: u32,
    markers: Vec<Marker>,
    skip_dirs: SkipDirs,
}

impl Matcher {
    pub fn new(options: &ScanOptions) -> AppResult<Self> {
        if options.max_depth > MAX_DEPTH_LIMIT {
            return Err(AppError::invalid_input(format!(
                "Scan depth can be at most {MAX_DEPTH_LIMIT}."
            )));
        }
        if options.markers.is_empty() || options.markers.len() > MAX_MARKERS {
            return Err(AppError::invalid_input(format!(
                "Send between 1 and {MAX_MARKERS} markers."
            )));
        }

        let markers = options
            .markers
            .iter()
            .map(|raw| parse_marker(raw))
            .collect::<AppResult<Vec<_>>>()?;

        Ok(Self {
            max_depth: options.max_depth,
            markers,
            skip_dirs: SkipDirs::new(&options.skip_dirs)?,
        })
    }

    fn skips(&self, name: &str) -> bool {
        self.skip_dirs.skips(name)
    }

    fn name_matches(&self, file_name: &str) -> bool {
        self.markers.iter().any(|marker| match marker {
            Marker::Name(pattern) => glob_match(pattern, file_name),
            Marker::Path(_) => false,
        })
    }

    /// Does `rel` (a `/`-separated path below the project) match any marker?
    fn rel_matches(&self, rel: &str) -> bool {
        let file_name = rel.rsplit('/').next().unwrap_or(rel);
        self.markers.iter().any(|marker| match marker {
            Marker::Name(pattern) => glob_match(pattern, file_name),
            Marker::Path(path) => {
                let rel = rel.to_lowercase();
                rel == *path || rel.ends_with(&format!("/{path}"))
            }
        })
    }
}

fn parse_marker(raw: &str) -> AppResult<Marker> {
    let normalized = raw.trim().replace('\\', "/");
    let invalid = || AppError::invalid_input("Invalid marker.").with_detail(raw.to_string());
    if normalized.is_empty() || normalized.starts_with('/') || normalized.contains(':') {
        return Err(invalid());
    }
    let parts: Vec<&str> = normalized.split('/').collect();
    if parts
        .iter()
        .any(|part| part.is_empty() || *part == "." || *part == "..")
    {
        return Err(invalid());
    }
    if parts.len() == 1 {
        Ok(Marker::Name(normalized))
    } else if normalized.contains('*') {
        // Wildcards only in plain file-name markers.
        Err(invalid())
    } else {
        Ok(Marker::Path(normalized.to_lowercase()))
    }
}

/// Case-insensitive match with `*` as the only wildcard.
pub fn glob_match(pattern: &str, name: &str) -> bool {
    let pattern: Vec<char> = pattern.to_lowercase().chars().collect();
    let name: Vec<char> = name.to_lowercase().chars().collect();
    let (mut p, mut n) = (0, 0);
    let (mut star, mut star_n) = (None, 0);
    while n < name.len() {
        if p < pattern.len() && pattern[p] != '*' && pattern[p] == name[n] {
            p += 1;
            n += 1;
        } else if p < pattern.len() && pattern[p] == '*' {
            star = Some(p);
            star_n = n;
            p += 1;
        } else if let Some(s) = star {
            p = s + 1;
            star_n += 1;
            n = star_n;
        } else {
            return false;
        }
    }
    pattern[p..].iter().all(|c| *c == '*')
}

#[derive(Clone)]
pub struct Entry {
    pub name: String,
    pub path: PathBuf,
    pub is_dir: bool,
    pub is_file: bool,
}

/// Lists a folder without following symlinks or junctions. Unreadable entries are skipped.
pub fn read_entries(dir: &Path) -> std::io::Result<Vec<Entry>> {
    let mut entries = Vec::new();
    for entry in fs::read_dir(dir)? {
        let Ok(entry) = entry else { continue };
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_symlink() {
            continue;
        }
        let Some(name) = entry.file_name().to_str().map(str::to_owned) else {
            continue;
        };
        entries.push(Entry {
            name,
            path: entry.path(),
            is_dir: file_type.is_dir(),
            is_file: file_type.is_file(),
        });
    }
    entries.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(entries)
}

pub fn mtime_ms(path: &Path) -> Option<u64> {
    let modified = fs::metadata(path).ok()?.modified().ok()?;
    let millis = modified.duration_since(UNIX_EPOCH).ok()?.as_millis();
    u64::try_from(millis).ok()
}

/// The facts about one project folder, without looking for other projects.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Inspection {
    pub markers_found: Vec<String>,
    pub has_git: bool,
    pub dir_mtime_ms: Option<u64>,
}

/// Reads one project folder, which must be canonical and allowed.
pub fn inspect(dir: &Path, matcher: &Matcher) -> AppResult<Inspection> {
    let entries = read_entries(dir)
        .map_err(|error| AppError::io("Couldn't read the project folder.", &error))?;
    Ok(Inspection {
        markers_found: collect_markers(&entries, matcher),
        has_git: has_git(&entries),
        dir_mtime_ms: mtime_ms(dir),
    })
}

fn has_git(entries: &[Entry]) -> bool {
    entries.iter().any(|entry| entry.name == ".git")
}

/// Walks one root. `root_path` must already be canonical and allowed.
pub fn scan_root(
    root_id: &str,
    root_path: &Path,
    matcher: &Matcher,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(usize, usize),
) -> AppResult<RootScan> {
    if !root_path.is_dir() {
        return Err(
            AppError::not_found("The scan root folder no longer exists.")
                .with_detail(root_path.display().to_string()),
        );
    }

    let mut scan = RootScan::default();
    // (folder, depth below the root, depth below the enclosing project if inside one)
    let mut stack: Vec<(PathBuf, u32, Option<u32>)> = vec![(root_path.to_path_buf(), 0, None)];

    while let Some((dir, depth, inside)) = stack.pop() {
        if cancel.load(Ordering::Relaxed) {
            scan.cancelled = true;
            break;
        }
        let entries = match read_entries(&dir) {
            Ok(entries) => entries,
            Err(error) if depth == 0 => {
                return Err(AppError::io("Couldn't read the scan root.", &error))
            }
            Err(_) => continue, // permission denied etc.: skip this folder
        };
        scan.dirs_visited += 1;
        if scan.dirs_visited % PROGRESS_EVERY_DIRS == 0 {
            progress(scan.dirs_visited, scan.candidates.len());
        }

        let has_git = has_git(&entries);
        let is_project = match inside {
            // Inside a project only a deeply nested repository starts a new one (rule 5).
            Some(level) => has_git && level > MARKER_DEPTH,
            None => has_git || has_marker(&dir, &entries, matcher) || is_fullstack(&entries),
        };

        let child_inside = if is_project {
            scan.candidates.push(ScanCandidate {
                root_id: root_id.to_string(),
                markers_found: collect_markers(&entries, matcher),
                has_git,
                dir_mtime_ms: mtime_ms(&dir),
                path: dir.clone(),
            });
            Some(1)
        } else {
            inside.map(|level| level + 1)
        };

        if depth < matcher.max_depth {
            // Reverse so the stack pops folders in name order.
            for entry in entries.iter().rev() {
                if entry.is_dir && !matcher.skips(&entry.name) {
                    stack.push((entry.path.clone(), depth + 1, child_inside));
                }
            }
        }
    }

    progress(scan.dirs_visited, scan.candidates.len());
    scan.candidates.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(scan)
}

fn has_marker(dir: &Path, entries: &[Entry], matcher: &Matcher) -> bool {
    entries
        .iter()
        .any(|e| e.is_file && matcher.name_matches(&e.name))
        || matcher.markers.iter().any(|marker| match marker {
            Marker::Path(rel) => dir.join(rel).is_file(),
            Marker::Name(_) => false,
        })
}

/// Rule 3: `frontend/` + `backend/` side by side.
fn is_fullstack(entries: &[Entry]) -> bool {
    let has = |name: &str| {
        entries
            .iter()
            .any(|e| e.is_dir && e.name.eq_ignore_ascii_case(name))
    };
    has("frontend") && has("backend")
}

/// Marker files inside a project, up to [`MARKER_DEPTH`] folder levels down.
fn collect_markers(top: &[Entry], matcher: &Matcher) -> Vec<String> {
    let mut found = Vec::new();
    let mut visited = 0usize;
    // (entries of a folder, its path relative to the project, its depth)
    let mut queue: Vec<(Vec<Entry>, String, u32)> = vec![(top.to_vec(), String::new(), 0)];

    while let Some((entries, rel_dir, depth)) = queue.pop() {
        for entry in entries {
            visited += 1;
            if visited > MARKER_WALK_ENTRY_LIMIT {
                break;
            }
            let rel = if rel_dir.is_empty() {
                entry.name.clone()
            } else {
                format!("{rel_dir}/{}", entry.name)
            };
            if entry.is_file && matcher.rel_matches(&rel) {
                found.push(rel);
            } else if entry.is_dir && depth < MARKER_DEPTH && !matcher.skips(&entry.name) {
                if let Ok(children) = read_entries(&entry.path) {
                    queue.push((children, rel, depth + 1));
                }
            }
        }
    }
    found.sort();
    found
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn tree(files: &[&str]) -> (TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        for file in files {
            let path = base.join(file);
            if file.ends_with('/') {
                fs::create_dir_all(&path).unwrap();
            } else {
                fs::create_dir_all(path.parent().unwrap()).unwrap();
                fs::write(&path, "{}").unwrap();
            }
        }
        (dir, base)
    }

    fn options(max_depth: u32) -> ScanOptions {
        ScanOptions {
            max_depth,
            markers: vec![
                "package.json".into(),
                "*.csproj".into(),
                "*.sln".into(),
                "src-tauri/tauri.conf.json".into(),
            ],
            skip_dirs: vec![],
        }
    }

    fn scan(base: &Path, opts: ScanOptions) -> RootScan {
        let matcher = Matcher::new(&opts).unwrap();
        scan_root(
            "r1",
            base,
            &matcher,
            &AtomicBool::new(false),
            &mut |_, _| {},
        )
        .unwrap()
    }

    fn rel_paths(base: &Path, scan: &RootScan) -> Vec<String> {
        scan.candidates
            .iter()
            .map(|c| {
                c.path
                    .strip_prefix(base)
                    .unwrap()
                    .to_string_lossy()
                    .replace('\\', "/")
            })
            .collect()
    }

    #[test]
    fn finds_projects_by_marker_and_by_git() {
        let (_d, base) = tree(&[
            "web/package.json",
            "api/Api.csproj",
            "notes/.git/",
            "empty/",
        ]);
        let result = scan(&base, options(4));
        assert_eq!(rel_paths(&base, &result), ["api", "notes", "web"]);
        let notes = result
            .candidates
            .iter()
            .find(|c| c.path.ends_with("notes"))
            .unwrap();
        assert!(notes.has_git);
        assert!(notes.markers_found.is_empty());
        assert!(notes.dir_mtime_ms.is_some());
        assert_eq!(notes.root_id, "r1");
    }

    #[test]
    fn inspecting_a_project_matches_what_the_scan_reports() {
        let (_d, base) = tree(&["app/.git/", "app/package.json", "app/web/package.json"]);
        let scanned = scan(&base, options(4)).candidates.remove(0);
        let inspected = inspect(&scanned.path, &Matcher::new(&options(0)).unwrap()).unwrap();
        assert_eq!(inspected.markers_found, scanned.markers_found);
        assert_eq!(inspected.markers_found.len(), 2);
        assert_eq!(inspected.has_git, scanned.has_git);
        assert_eq!(inspected.dir_mtime_ms, scanned.dir_mtime_ms);
    }

    #[test]
    fn treats_a_git_file_as_a_repo() {
        // Worktrees and submodules have a `.git` file instead of a folder.
        let (_d, base) = tree(&["wt/.git"]);
        let result = scan(&base, options(4));
        assert_eq!(rel_paths(&base, &result), ["wt"]);
        assert!(result.candidates[0].has_git);
    }

    #[test]
    fn does_not_look_for_projects_inside_projects() {
        let (_d, base) = tree(&[
            "mono/.git/",
            "mono/packages/a/package.json",
            "mono/packages/a/deep/package.json",
            "mono/frontend/package.json",
            "mono/backend/Api/Api.csproj",
        ]);
        let result = scan(&base, options(4));
        assert_eq!(rel_paths(&base, &result), ["mono"]);
        // Two folder levels deep at most: packages/a/deep/ is not searched.
        assert_eq!(
            result.candidates[0].markers_found,
            [
                "backend/Api/Api.csproj",
                "frontend/package.json",
                "packages/a/package.json"
            ]
        );
    }

    #[test]
    fn treats_frontend_plus_backend_as_one_project() {
        let (_d, base) = tree(&[
            "shop/frontend/package.json",
            "shop/backend/package.json",
            "lonely/frontend/package.json",
        ]);
        let result = scan(&base, options(4));
        assert_eq!(rel_paths(&base, &result), ["lonely/frontend", "shop"]);
        let shop = result
            .candidates
            .iter()
            .find(|c| c.path.ends_with("shop"))
            .unwrap();
        assert_eq!(
            shop.markers_found,
            ["backend/package.json", "frontend/package.json"]
        );
        assert!(!shop.has_git);
    }

    #[test]
    fn splits_off_repos_nested_deeper_than_two_levels() {
        let (_d, base) = tree(&[
            "outer/.git/",
            "outer/package.json",
            "outer/libs/sub/.git/",
            "outer/vendor/a/b/inner/.git/",
            "outer/vendor/a/b/inner/package.json",
        ]);
        let result = scan(&base, options(6));
        assert_eq!(
            rel_paths(&base, &result),
            ["outer", "outer/vendor/a/b/inner"],
            "libs/sub is a submodule at depth 2 and stays part of outer"
        );
    }

    #[test]
    fn nested_repo_search_respects_max_depth() {
        let (_d, base) = tree(&["outer/.git/", "outer/a/b/c/inner/.git/"]);
        assert_eq!(rel_paths(&base, &scan(&base, options(4))), ["outer"]);
        assert_eq!(
            rel_paths(&base, &scan(&base, options(5))),
            ["outer", "outer/a/b/c/inner"]
        );
    }

    #[test]
    fn collects_path_markers_and_nested_markers_up_to_depth_two() {
        let (_d, base) = tree(&[
            "app/package.json",
            "app/src-tauri/tauri.conf.json",
            "app/a/b/package.json",
            "app/a/b/c/package.json",
        ]);
        let result = scan(&base, options(4));
        assert_eq!(
            result.candidates[0].markers_found,
            [
                "a/b/package.json",
                "package.json",
                "src-tauri/tauri.conf.json"
            ]
        );
    }

    #[test]
    fn detects_a_project_from_a_path_marker_alone() {
        let (_d, base) = tree(&["rusty/src-tauri/tauri.conf.json"]);
        let result = scan(&base, options(4));
        assert_eq!(rel_paths(&base, &result), ["rusty"]);
    }

    #[test]
    fn the_root_itself_can_be_a_project() {
        let (_d, base) = tree(&["package.json", "sub/package.json"]);
        let result = scan(&base, options(4));
        assert_eq!(result.candidates.len(), 1);
        assert_eq!(result.candidates[0].path, base);
    }

    #[test]
    fn skips_hidden_default_and_custom_folders() {
        let (_d, base) = tree(&[
            ".hidden/p/package.json",
            "node_modules/p/package.json",
            "Build/p/package.json",
            "vendor/p/package.json",
            "keep/p/package.json",
        ]);
        let mut opts = options(4);
        opts.skip_dirs = vec!["vendor".into()];
        let result = scan(&base, opts);
        assert_eq!(rel_paths(&base, &result), ["keep/p"]);
    }

    #[test]
    fn skip_names_can_use_wildcards() {
        let skip = SkipDirs::new(&["*-backup".into(), "Old*".into()]).unwrap();
        for name in ["site-backup", "OLD", "old stuff", "node_modules", ".cache"] {
            assert!(skip.skips(name), "{name}");
        }
        for name in ["backup", "gold", "src"] {
            assert!(!skip.skips(name), "{name}");
        }
        for bad in ["", "*", "**", "a/b", "a\\b", ".."] {
            assert!(SkipDirs::new(&[bad.into()]).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn respects_max_depth() {
        let (_d, base) = tree(&["a/b/c/package.json", "a/x/package.json"]);
        assert_eq!(rel_paths(&base, &scan(&base, options(2))), ["a/x"]);
        assert_eq!(rel_paths(&base, &scan(&base, options(3))), ["a/b/c", "a/x"]);
    }

    #[test]
    fn matches_markers_case_insensitively_with_wildcards() {
        assert!(glob_match("*.csproj", "Api.CSPROJ"));
        assert!(glob_match("*.sln*", "App.slnx"));
        assert!(glob_match("package.json", "Package.json"));
        assert!(!glob_match("*.csproj", "Api.csproj.user"));
        assert!(!glob_match("package.json", "package.json5"));
    }

    #[test]
    fn rejects_unsafe_markers_and_options() {
        for bad in ["", "/etc/passwd", "../x", "a/../b", "C:/x", "src/*.json"] {
            let mut opts = options(4);
            opts.markers = vec![bad.into()];
            assert!(Matcher::new(&opts).is_err(), "marker {bad:?} accepted");
        }
        let mut opts = options(4);
        opts.skip_dirs = vec!["a/b".into()];
        assert!(Matcher::new(&opts).is_err());
        assert!(Matcher::new(&options(MAX_DEPTH_LIMIT + 1)).is_err());
        let mut opts = options(4);
        opts.markers.clear();
        assert!(Matcher::new(&opts).is_err());
    }

    #[test]
    fn stops_when_cancelled() {
        let (_d, base) = tree(&["a/package.json"]);
        let matcher = Matcher::new(&options(4)).unwrap();
        let cancel = AtomicBool::new(true);
        let result = scan_root("r1", &base, &matcher, &cancel, &mut |_, _| {}).unwrap();
        assert!(result.cancelled);
        assert!(result.candidates.is_empty());
    }

    #[test]
    fn reports_a_missing_root() {
        let (_d, base) = tree(&[]);
        let matcher = Matcher::new(&options(4)).unwrap();
        let error = scan_root(
            "r1",
            &base.join("gone"),
            &matcher,
            &AtomicBool::new(false),
            &mut |_, _| {},
        )
        .unwrap_err();
        assert_eq!(error.code, crate::error::ErrorCode::NotFound);
    }

    /// Copies a fixture tree, renaming `_git` folders to `.git` (see tests/fixtures/projects/README.md).
    fn copy_fixture(from: &Path, to: &Path) {
        fs::create_dir_all(to).unwrap();
        for entry in fs::read_dir(from).unwrap() {
            let entry = entry.unwrap();
            let name = entry.file_name();
            let target_name = if name == "_git" { ".git".into() } else { name };
            let target = to.join(target_name);
            if entry.file_type().unwrap().is_dir() {
                copy_fixture(&entry.path(), &target);
            } else {
                fs::copy(entry.path(), target).unwrap();
            }
        }
    }

    #[test]
    fn finds_the_expected_projects_in_the_fixtures() {
        let fixtures = Path::new(env!("CARGO_MANIFEST_DIR")).join("../tests/fixtures/projects");
        let markers: Vec<String> =
            serde_json::from_str(&fs::read_to_string(fixtures.join("markers.json")).unwrap())
                .unwrap();
        let expected: Vec<String> =
            serde_json::from_str(&fs::read_to_string(fixtures.join("expected.json")).unwrap())
                .unwrap();

        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        copy_fixture(&fixtures, &base);

        let opts = ScanOptions {
            max_depth: 4,
            markers,
            skip_dirs: vec![],
        };
        assert_eq!(rel_paths(&base, &scan(&base, opts)), expected);
    }

    #[cfg(unix)]
    #[test]
    fn does_not_follow_symlinks() {
        let (_d, base) = tree(&["outside/p/package.json", "root/"]);
        std::os::unix::fs::symlink(base.join("outside"), base.join("root").join("link")).unwrap();
        let result = scan(&base.join("root"), options(4));
        assert!(result.candidates.is_empty());
    }

    #[cfg(windows)]
    #[test]
    fn does_not_follow_junctions() {
        let (_d, base) = tree(&["outside/p/package.json", "root/"]);
        let status = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(base.join("root").join("link"))
            .arg(base.join("outside"))
            .stdout(std::process::Stdio::null())
            .status()
            .unwrap();
        assert!(status.success());
        let result = scan(&base.join("root"), options(4));
        assert!(result.candidates.is_empty());
    }
}
