//! Creating projects (SPEC-phase-4.md §3 to §6, SPEC-phase-5.md, and ADR-0011 to
//! ADR-0013). The webview sends ids, a name and a folder in a scan root, but never a
//! program, an argument or an absolute path.

use super::blocking;
use crate::error::{AppError, AppResult, ErrorCode};
use crate::launch;
use crate::library::LibraryStore;
use crate::scaffold::basics::Basics;
use crate::scaffold::catalog::{self, Catalog};
use crate::scaffold::create::{self, Workspace};
use crate::scaffold::edits;
use crate::scaffold::notes::{self, Note};
use crate::scaffold::steps::{Download, Question, Tool};
use crate::scaffold::templates::Choice;
use crate::security::roots::RootsStore;
use crate::trash::move_to_trash;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tokio::sync::Notify;

pub const OUTPUT_EVENT: &str = "scaffold://output";
const FOLDER: &str = "new-projects";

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
    /// Ids from the catalog.
    choices: Vec<String>,
    root_id: String,
    /// In the scan root, with `/`. "" is the root itself.
    folder: String,
    name: String,
    basics: Basics,
}

/// Whether the new project can get its own repository. It's only created if the user wants.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum GitState {
    Available,
    /// The new folder would be in another repository.
    InRepository,
    Missing,
}

/// What would happen, for the confirmation.
#[derive(Debug, Serialize)]
pub struct Plan {
    /// Where the project goes.
    path: PathBuf,
    /// Everything that runs, in this order: each program and its arguments.
    commands: Vec<Vec<String>>,
    /// The tool and its version.
    tool: String,
    /// What is downloaded first. A native dialog asks before that.
    download: Option<Download>,
    /// Files that DevLab changes after the tool, for the choices and the name.
    changes: Vec<&'static str>,
    /// Files that DevLab creates for the choices. They never replace one.
    creates: Vec<&'static str>,
    /// Basic files that DevLab adds, unless the tool creates them.
    adds: Vec<&'static str>,
    git: GitState,
    /// Known problems and what is needed, to read before it's created.
    notes: Vec<&'static Note>,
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
    /// Chosen basic files that the tool already created, so they weren't added.
    kept: Vec<&'static str>,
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
    choice: Choice,
    target: PathBuf,
    base: PathBuf,
    tool: Tool,
    commands: Vec<Vec<String>>,
}

async fn check(app: &AppHandle, project: &NewProject) -> AppResult<Checked> {
    let choice = catalog::resolve(&project.choices)?;
    choice.check_name(&project.name)?;
    project.basics.check(choice.basics())?;
    let (handle, request) = (app.clone(), project.clone());
    let target = blocking(move || target(&handle, &request)).await?;
    let mut forbidden = app.state::<RootsStore>().allowed_paths()?;
    forbidden.extend(app.state::<LibraryStore>().saved());
    let base = base_dir(app)?;
    let tool = Tool::find(&choice, &base, &forbidden).await?;
    let commands = tool.commands(&choice, &base, &project.name);
    Ok(Checked {
        choice,
        target,
        base,
        tool,
        commands,
    })
}

/// Asks in a native dialog, which the webview can't answer. Async, so it doesn't block the
/// main thread.
fn ask_to_download(app: &AppHandle, download: &Download, commands: &[Vec<String>]) -> bool {
    let question = Question::new(download, commands);
    app.dialog()
        .message(question.text)
        .title(question.title)
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            question.accept.to_string(),
            "Cancel".to_string(),
        ))
        .blocking_show()
}

/// Everything that can be chosen, and which choices work together.
#[tauri::command]
pub fn scaffold_catalog() -> &'static Catalog {
    catalog::catalog()
}

/// Checks everything that `scaffold_create` checks before it starts. Changes nothing.
#[tauri::command]
pub async fn scaffold_plan(app: AppHandle, project: NewProject) -> AppResult<Plan> {
    let checked = check(&app, &project).await?;
    let parent = checked.target.parent().map(Path::to_path_buf);
    let in_repository =
        blocking(move || Ok(parent.is_none_or(|parent| crate::git::in_repository(&parent))));
    let git = if in_repository.await? {
        GitState::InRepository
    } else if crate::git::version().await.is_none() {
        GitState::Missing
    } else {
        GitState::Available
    };
    Ok(Plan {
        git,
        notes: notes::for_choices(&project.choices),
        path: checked.target,
        tool: checked.tool.label(),
        download: checked.tool.download(),
        changes: checked.choice.changed_files(),
        creates: checked
            .choice
            .new_files()
            .iter()
            .map(|new| new.file)
            .collect(),
        adds: project
            .basics
            .chosen()
            .iter()
            .map(|basic| basic.file())
            .collect(),
        commands: checked.commands,
    })
}

/// Creates a project, after the user confirmed the plan. Asks again in a native dialog if
/// something is downloaded. Fails only if nothing was started.
#[tauri::command]
pub async fn scaffold_create(
    app: AppHandle,
    creating: State<'_, Creating>,
    project: NewProject,
) -> AppResult<Outcome> {
    let guard = creating.start()?;
    let mut checked = check(&app, &project).await?;
    if let Some(download) = checked.tool.download() {
        if !ask_to_download(&app, &download, &checked.commands) {
            return Err(AppError::new(
                ErrorCode::Cancelled,
                "Cancelled. Nothing was downloaded.",
            ));
        }
        // Again: the question can have been open for a long time.
        let confirmed = checked.commands;
        checked = check(&app, &project).await?;
        if checked.commands != confirmed {
            return Err(AppError::new(
                ErrorCode::Conflict,
                "The tools changed in the meantime, so nothing was started. Try again.",
            ));
        }
    }
    let (tool, base) = (checked.tool.clone(), checked.base.clone());
    let workspace = blocking(move || {
        tool.prepare(&base)?;
        create::create_workspace(&base, tool.refused())
    })
    .await?;

    let workspace = Arc::new(workspace);
    let result = create_in(&app, &guard, &project, &checked, &workspace).await;
    let error = match result {
        Ok((path, kept)) => {
            return Ok(Outcome {
                path: Some(path),
                kept,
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
        kept: Vec::new(),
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
) -> AppResult<(PathBuf, Vec<&'static str>)> {
    let Checked {
        choice, base, tool, ..
    } = checked;
    let on_line = |line: String| {
        if let Err(error) = app.emit(OUTPUT_EVENT, line) {
            eprintln!("failed to emit the tool's output: {error}");
        }
    };
    let (work, cancel) = (&workspace.dir, &guard.cancel);
    tool.run(choice, base, work, &project.name, cancel, &on_line)
        .await?;

    let (handle, request) = (app.clone(), project.clone());
    let workspace = Arc::clone(workspace);
    let (choice, tool, base) = (choice.clone(), tool.clone(), base.clone());
    blocking(move || {
        tool.copy_template(&base, &workspace.dir, &request.name)?;
        // First, so that nothing below can follow a link. Then again, with the changes.
        create::check_result(&workspace, &request.name)?;
        let dir = workspace.dir.join(&request.name);
        edits::apply(&dir, choice.edits(), &choice.new_files(), &request.name)?;
        let kept = request
            .basics
            .write(&dir, &request.name, choice.gitignore())?;
        let created = create::check_result(&workspace, &request.name)?;
        // Again: the tool can have taken minutes.
        let target = target(&handle, &request)?;
        create::place(&workspace, &request.name, &created, &target)?;
        Ok((target, kept))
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
            r#"{"choices":["dotnet-console"],"template":"react","style":"tailwind","rootId":"r","folder":"","name":"app",
                "basics":{"readme":null,"gitignore":false,"editorconfig":false,"license":null},
                "program":"evil.exe","args":["-x"],"path":"C:\\evil"}"#,
        )
        .unwrap();
        let choice = catalog::resolve(&request.choices).unwrap();
        assert_eq!(
            choice.args(&request.name),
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
    }
}
