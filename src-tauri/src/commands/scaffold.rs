//! Creating projects (SPEC-phase-4.md §3, ADR-0011). The webview sends ids, a name and a
//! folder in a scan root, but never a program, an argument or an absolute path.

use super::blocking;
use crate::error::{AppError, AppResult, ErrorCode};
use crate::launch;
use crate::library::LibraryStore;
use crate::scaffold::create::{self, Workspace};
use crate::scaffold::templates::{self, Template, TEMPLATES};
use crate::scaffold::{run, tools};
use crate::security::roots::RootsStore;
use crate::trash::move_to_trash;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::Notify;

pub const OUTPUT_EVENT: &str = "scaffold://output";
const TIMEOUT: Duration = Duration::from_secs(5 * 60);
const FOLDER: &str = "new-projects";
/// Not an id, so it's never taken for a private folder of a tool.
const DOTNET_HOME: &str = "dotnet-home";

/// The project that is being created, and how to cancel it. Only one at a time.
#[derive(Debug, Default)]
pub struct Creating(Mutex<Option<Arc<Notify>>>);

struct CreatingGuard<'a> {
    creating: &'a Creating,
    cancel: Arc<Notify>,
}

impl Creating {
    fn current(&self) -> MutexGuard<'_, Option<Arc<Notify>>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn start(&self) -> AppResult<CreatingGuard<'_>> {
        let mut current = self.current();
        if current.is_some() {
            return Err(AppError::new(
                ErrorCode::Conflict,
                "DevLab is already creating a project. Wait for it to finish.",
            ));
        }
        let cancel = Arc::new(Notify::new());
        *current = Some(Arc::clone(&cancel));
        Ok(CreatingGuard {
            creating: self,
            cancel,
        })
    }

    /// Returns false if nothing is being created. It also counts if the tool is only just
    /// starting.
    fn cancel(&self) -> bool {
        let current = self.current();
        current.as_ref().map(|cancel| cancel.notify_one()).is_some()
    }
}

impl Drop for CreatingGuard<'_> {
    fn drop(&mut self) {
        *self.creating.current() = None;
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewProject {
    template: String,
    root_id: String,
    /// In the scan root, with `/`. "" is the root itself.
    folder: String,
    name: String,
}

/// What would happen, for the confirmation.
#[derive(Debug, Serialize)]
pub struct Plan {
    /// Where the project goes.
    path: PathBuf,
    /// The tool and its arguments, each on its own.
    command: Vec<String>,
    version: String,
}

/// Something that a failed creation left in DevLab's own data.
#[derive(Debug, Serialize)]
pub struct Leftover {
    id: String,
    path: PathBuf,
}

#[derive(Debug, Serialize)]
pub struct Outcome {
    /// The new project, or None if it wasn't created.
    path: Option<PathBuf>,
    error: Option<AppError>,
    leftover: Option<Leftover>,
}

fn base_dir(app: &AppHandle) -> AppResult<PathBuf> {
    let data = app.path().app_local_data_dir().map_err(|error| {
        AppError::new(ErrorCode::Io, "Couldn't find the data folder.")
            .with_detail(error.to_string())
    })?;
    Ok(data.join(FOLDER))
}

fn target(app: &AppHandle, project: &NewProject) -> AppResult<PathBuf> {
    let root = app.state::<RootsStore>().get(&project.root_id)?;
    create::check_target(&root.path, &project.folder, &project.name)
}

struct Checked {
    template: Template,
    target: PathBuf,
    program: PathBuf,
    version: String,
}

async fn check(app: &AppHandle, project: &NewProject) -> AppResult<Checked> {
    let template = templates::find(&project.template)?;
    let (handle, request) = (app.clone(), project.clone());
    let target = blocking(move || target(&handle, &request)).await?;
    let mut forbidden = app.state::<RootsStore>().allowed_paths()?;
    forbidden.extend(app.state::<LibraryStore>().saved());
    let (program, version) = tools::dotnet(&forbidden).await?;
    Ok(Checked {
        template,
        target,
        program,
        version,
    })
}

#[tauri::command]
pub fn scaffold_templates() -> &'static [Template] {
    TEMPLATES
}

/// Checks everything that `scaffold_create` checks before it starts. Changes nothing.
#[tauri::command]
pub async fn scaffold_plan(app: AppHandle, project: NewProject) -> AppResult<Plan> {
    let checked = check(&app, &project).await?;
    let program = checked.program.display().to_string();
    let args = checked.template.args(&project.name);
    Ok(Plan {
        path: checked.target,
        command: std::iter::once(program).chain(args).collect(),
        version: checked.version,
    })
}

/// Creates a project, after the user confirmed the plan. Fails only if nothing was started.
#[tauri::command]
pub async fn scaffold_create(
    app: AppHandle,
    creating: State<'_, Creating>,
    project: NewProject,
) -> AppResult<Outcome> {
    let guard = creating.start()?;
    let checked = check(&app, &project).await?;
    let base = base_dir(&app)?;
    let (workspace, home) = blocking(move || {
        let workspace = create::create_workspace(&base)?;
        let home = base.join(DOTNET_HOME);
        std::fs::create_dir_all(&home).map_err(|error| {
            create::discard_empty(&workspace);
            AppError::io("Couldn't create a folder for the tool.", &error)
        })?;
        Ok((workspace, home))
    })
    .await?;

    let workspace = Arc::new(workspace);
    let result = create_in(&app, &guard, &project, &checked, &workspace, &home).await;
    let error = match result {
        Ok(path) => {
            return Ok(Outcome {
                path: Some(path),
                error: None,
                leftover: None,
            })
        }
        Err(error) => error,
    };
    let left = blocking(move || {
        Ok(create::discard_empty(&workspace).then(|| Leftover {
            id: workspace.id.clone(),
            path: workspace.dir.clone(),
        }))
    });
    Ok(Outcome {
        path: None,
        error: Some(error),
        leftover: left.await?,
    })
}

async fn create_in(
    app: &AppHandle,
    guard: &CreatingGuard<'_>,
    project: &NewProject,
    checked: &Checked,
    workspace: &Arc<Workspace>,
    home: &Path,
) -> AppResult<PathBuf> {
    let args = checked.template.args(&project.name);
    let command = tools::dotnet_command(&checked.program, &args, &workspace.dir, home);
    let on_line = |line: String| {
        if let Err(error) = app.emit(OUTPUT_EVENT, line) {
            eprintln!("failed to emit the tool's output: {error}");
        }
    };
    run::run(command, &guard.cancel, TIMEOUT, &on_line).await?;

    let (handle, request) = (app.clone(), project.clone());
    let workspace = Arc::clone(workspace);
    blocking(move || {
        let created = create::check_result(&workspace, &request.name)?;
        // Again: the tool can have taken minutes.
        let target = target(&handle, &request)?;
        create::place(&workspace, &request.name, &created, &target)?;
        Ok(target)
    })
    .await
}

/// Stops the tool and everything it started. Returns false if nothing is being created.
#[tauri::command]
pub fn scaffold_cancel(creating: State<'_, Creating>) -> bool {
    creating.cancel()
}

/// Shows what a failed creation left, in Explorer or Finder.
#[tauri::command]
pub async fn scaffold_reveal_leftover(app: AppHandle, id: String) -> AppResult<()> {
    let base = base_dir(&app)?;
    blocking(move || launch::reveal(&create::leftover(&base, &id)?)).await
}

/// Moves what a failed creation left to the Recycle Bin or Trash. Ask first. Not while a
/// tool can still be using it.
#[tauri::command]
pub async fn scaffold_trash_leftover(
    app: AppHandle,
    creating: State<'_, Creating>,
    id: String,
) -> AppResult<()> {
    let _guard = creating.start()?;
    let base = base_dir(&app)?;
    blocking(move || move_to_trash(&create::leftover(&base, &id)?)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_one_project_at_a_time() {
        let creating = Creating::default();
        assert!(!creating.cancel());
        let guard = creating.start().unwrap();
        let error = creating.start().err().unwrap();
        assert_eq!(error.code, ErrorCode::Conflict);
        assert!(creating.cancel());
        drop(guard);
        assert!(!creating.cancel());
        assert!(creating.start().is_ok());
    }

    #[test]
    fn the_request_has_no_program_or_arguments() {
        let request: NewProject = serde_json::from_str(
            r#"{"template":"dotnet-console","rootId":"r","folder":"","name":"app",
                "program":"evil.exe","args":["-x"],"path":"C:\\evil"}"#,
        )
        .unwrap();
        let template = templates::find(&request.template).unwrap();
        assert_eq!(
            template.args(&request.name),
            [
                "new",
                "console",
                "--name",
                "app",
                "--output",
                "app",
                "--no-restore",
                "--no-update-check"
            ]
        );
        for id in ["", "console", "dotnet-console ", "--help", "../x"] {
            assert!(templates::find(id).is_err(), "{id:?}");
        }
    }
}
