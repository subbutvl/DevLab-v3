//! `scan_roots` / `scan_cancel`. The walk runs on a blocking thread, reports
//! `scan://progress` events and stops early when its scan id is cancelled.

use crate::error::{AppError, AppResult};
use crate::scanner::{self, Matcher, ScanCandidate, ScanOptions};
use crate::security::paths;
use crate::security::roots::RootsStore;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, State};

pub const PROGRESS_EVENT: &str = "scan://progress";
const MAX_SCAN_ID_LEN: usize = 64;

/// Cancellation flags of running scans, keyed by the caller's scan id.
#[derive(Default)]
pub struct ScanRegistry {
    running: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

impl ScanRegistry {
    fn start(&self, scan_id: &str) -> AppResult<Arc<AtomicBool>> {
        let mut running = self.lock()?;
        if running.contains_key(scan_id) {
            return Err(
                AppError::invalid_input("A scan with this id is already running.")
                    .with_detail(scan_id),
            );
        }
        let flag = Arc::new(AtomicBool::new(false));
        running.insert(scan_id.to_string(), Arc::clone(&flag));
        Ok(flag)
    }

    fn finish(&self, scan_id: &str) {
        if let Ok(mut running) = self.running.lock() {
            running.remove(scan_id);
        }
    }

    /// Returns false if no scan with this id is running.
    fn cancel(&self, scan_id: &str) -> AppResult<bool> {
        Ok(match self.lock()?.get(scan_id) {
            Some(flag) => {
                flag.store(true, Ordering::Relaxed);
                true
            }
            None => false,
        })
    }

    fn lock(&self) -> AppResult<std::sync::MutexGuard<'_, HashMap<String, Arc<AtomicBool>>>> {
        self.running.lock().map_err(|_| {
            AppError::new(crate::error::ErrorCode::Io, "Scan registry is unavailable.")
        })
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanProgress {
    pub scan_id: String,
    pub root_id: String,
    /// 0-based index of the root being scanned, out of `root_count`.
    pub root_index: usize,
    pub root_count: usize,
    pub dirs_visited: usize,
    pub candidates_found: usize,
}

/// A root to scan, as sent by the webview.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RootRequest {
    pub id: String,
    pub max_depth: u32,
}

/// A root from the allowlist, with the depth to scan it to.
pub struct ScanTarget {
    pub id: String,
    pub path: PathBuf,
    pub max_depth: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanResult {
    pub candidates: Vec<ScanCandidate>,
    pub cancelled: bool,
}

/// Scans the given roots. Every root id must be in the allowlist, and its folder must still
/// resolve to the stored canonical path (so a root swapped for a link is refused).
pub fn run_scan(
    targets: &[ScanTarget],
    markers: &[String],
    skip_dirs: &[String],
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(usize, &str, usize, usize),
) -> AppResult<ScanResult> {
    // Check every root's options before scanning the first one.
    let matchers = targets
        .iter()
        .map(|target| {
            Matcher::new(&ScanOptions {
                max_depth: target.max_depth,
                markers: markers.to_vec(),
                skip_dirs: skip_dirs.to_vec(),
            })
        })
        .collect::<AppResult<Vec<_>>>()?;
    let mut seen = HashSet::new();
    let mut candidates = Vec::new();
    let mut cancelled = false;

    for (index, (target, matcher)) in targets.iter().zip(&matchers).enumerate() {
        let (root_id, root_path) = (&target.id, &target.path);
        let resolved = paths::resolve(root_path)?;
        if !(paths::is_within(&resolved, root_path) && paths::is_within(root_path, &resolved)) {
            return Err(
                AppError::not_allowed("This scan root now points somewhere else.")
                    .with_detail(root_path.display().to_string()),
            );
        }
        let scan = scanner::scan_root(root_id, &resolved, matcher, cancel, &mut |dirs, found| {
            progress(index, root_id, dirs, found);
        })?;
        for candidate in scan.candidates {
            // Nested roots can find the same project twice.
            if seen.insert(candidate.path.clone()) {
                candidates.push(candidate);
            }
        }
        if scan.cancelled {
            cancelled = true;
            break;
        }
    }
    Ok(ScanResult {
        candidates,
        cancelled,
    })
}

#[tauri::command]
pub async fn scan_roots(
    app: AppHandle,
    store: State<'_, RootsStore>,
    registry: State<'_, ScanRegistry>,
    scan_id: String,
    roots: Vec<RootRequest>,
    markers: Vec<String>,
    skip_dirs: Vec<String>,
) -> AppResult<ScanResult> {
    if scan_id.is_empty() || scan_id.len() > MAX_SCAN_ID_LEN {
        return Err(AppError::invalid_input("Invalid scan id."));
    }
    let targets = roots
        .iter()
        .map(|request| {
            let root = store.get(&request.id)?;
            Ok(ScanTarget {
                id: root.id,
                path: root.path,
                max_depth: request.max_depth,
            })
        })
        .collect::<AppResult<Vec<_>>>()?;

    let cancel = registry.start(&scan_id)?;
    let worker_app = app.clone();
    let worker_id = scan_id.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let root_count = targets.len();
        run_scan(
            &targets,
            &markers,
            &skip_dirs,
            &cancel,
            &mut |root_index, root_id, dirs, found| {
                let event = ScanProgress {
                    scan_id: worker_id.clone(),
                    root_id: root_id.to_string(),
                    root_index,
                    root_count,
                    dirs_visited: dirs,
                    candidates_found: found,
                };
                if let Err(error) = worker_app.emit(PROGRESS_EVENT, event) {
                    eprintln!("failed to emit scan progress: {error}");
                }
            },
        )
    })
    .await;
    app.state::<ScanRegistry>().finish(&scan_id);

    result.map_err(|e| {
        AppError::new(
            crate::error::ErrorCode::Io,
            "The scan stopped unexpectedly.",
        )
        .with_detail(e.to_string())
    })?
}

/// Asks a running scan to stop. Returns false if it already finished.
#[tauri::command]
pub fn scan_cancel(registry: State<'_, ScanRegistry>, scan_id: String) -> AppResult<bool> {
    registry.cancel(&scan_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn target(id: &str, path: PathBuf) -> ScanTarget {
        ScanTarget {
            id: id.to_string(),
            path,
            max_depth: 4,
        }
    }

    fn markers() -> Vec<String> {
        vec!["package.json".into()]
    }

    #[test]
    fn dedupes_projects_found_through_nested_roots() {
        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        fs::create_dir_all(base.join("outer/inner/app")).unwrap();
        fs::write(base.join("outer/inner/app/package.json"), "{}").unwrap();
        let roots = vec![
            target("a", base.join("outer")),
            target("b", base.join("outer/inner")),
        ];
        let mut events = Vec::new();
        let result = run_scan(
            &roots,
            &markers(),
            &[],
            &AtomicBool::new(false),
            &mut |i, id, _, n| {
                events.push((i, id.to_string(), n));
            },
        )
        .unwrap();
        assert_eq!(result.candidates.len(), 1);
        assert_eq!(result.candidates[0].root_id, "a");
        assert!(!result.cancelled);
        assert_eq!(
            events.last().unwrap().0,
            1,
            "progress reported for both roots"
        );
    }

    #[test]
    fn scans_each_root_to_its_own_depth() {
        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        for root in ["shallow", "deep"] {
            let app = base.join(root).join("a").join("app");
            fs::create_dir_all(&app).unwrap();
            fs::write(app.join("package.json"), "{}").unwrap();
        }
        let mut targets = [
            target("shallow", base.join("shallow")),
            target("deep", base.join("deep")),
        ];
        targets[0].max_depth = 1;
        let cancel = AtomicBool::new(false);
        let scan = |targets: &[ScanTarget]| {
            run_scan(targets, &markers(), &[], &cancel, &mut |_, _, _, _| {})
        };

        let result = scan(&targets).unwrap();
        assert_eq!(result.candidates.len(), 1);
        assert_eq!(result.candidates[0].root_id, "deep");

        targets[1].max_depth = scanner::MAX_DEPTH_LIMIT + 1;
        assert!(scan(&targets).is_err());
    }

    #[test]
    fn registry_tracks_and_cancels_scans() {
        let registry = ScanRegistry::default();
        let flag = registry.start("s1").unwrap();
        assert!(registry.start("s1").is_err(), "duplicate ids are refused");
        assert!(registry.cancel("s1").unwrap());
        assert!(flag.load(Ordering::Relaxed));
        registry.finish("s1");
        assert!(!registry.cancel("s1").unwrap());
    }

    #[cfg(windows)]
    #[test]
    fn refuses_a_root_replaced_by_a_junction() {
        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        fs::create_dir_all(base.join("elsewhere")).unwrap();
        let status = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(base.join("root"))
            .arg(base.join("elsewhere"))
            .stdout(std::process::Stdio::null())
            .status()
            .unwrap();
        assert!(status.success());
        let roots = vec![target("a", base.join("root"))];
        let error = run_scan(
            &roots,
            &markers(),
            &[],
            &AtomicBool::new(false),
            &mut |_, _, _, _| {},
        )
        .unwrap_err();
        assert_eq!(error.code, crate::error::ErrorCode::NotAllowed);
    }

    #[cfg(unix)]
    #[test]
    fn refuses_a_root_replaced_by_a_symlink() {
        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        fs::create_dir_all(base.join("elsewhere")).unwrap();
        std::os::unix::fs::symlink(base.join("elsewhere"), base.join("root")).unwrap();
        let roots = vec![target("a", base.join("root"))];
        let error = run_scan(
            &roots,
            &markers(),
            &[],
            &AtomicBool::new(false),
            &mut |_, _, _, _| {},
        )
        .unwrap_err();
        assert_eq!(error.code, crate::error::ErrorCode::NotAllowed);
    }
}
