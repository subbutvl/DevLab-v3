//! Creates a project: where it goes, the private folder that the tool works in, and moving
//! the result into place (ADR-0011 §7, §8 and §10).

use crate::error::{AppError, AppResult, ErrorCode};
use crate::file_edits;
use crate::files::{self, in_project};
use crate::scanner::read_entries;
use crate::security::paths::{is_git_name, is_within};
use std::fs::{self, File, OpenOptions};
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};

const MAX_NAME: usize = 50;
const MAX_FILES: usize = 5_000;
const MAX_BYTES: u64 = 200 * 1024 * 1024;
const MAX_DEPTH: usize = 30;

/// Lower-case letters, digits and single dashes. So it can't be an option or a path, and it
/// works as a folder and package name everywhere.
pub fn check_name(name: &str) -> AppResult<()> {
    let refuse = |message: &str| Err(AppError::invalid_input(message));
    if name.is_empty() {
        return refuse("Enter a name.");
    }
    let valid = name.starts_with(|c: char| c.is_ascii_lowercase())
        && name
            .bytes()
            .all(|b| matches!(b, b'a'..=b'z' | b'0'..=b'9' | b'-'))
        && !name.contains("--")
        && !name.ends_with('-');
    if !valid {
        return refuse(
            "Use lower-case letters, digits and single dashes. Start with a letter, and don't end with a dash.",
        );
    }
    if name.len() > MAX_NAME {
        return refuse("Use at most 50 characters.");
    }
    file_edits::check_name(name) // names that Windows reserves, such as "con"
}

/// Where the project goes. `root` is a scan root, and `folder` is a folder in it, or "" for
/// the root itself. The folder has to exist, without links. The project can't exist yet.
pub fn check_target(root: &Path, folder: &str, name: &str) -> AppResult<PathBuf> {
    check_name(name)?;
    let parent = files::existing(root, folder).map_err(|error| match error.code {
        ErrorCode::NotFound => AppError::not_found("This folder doesn't exist."),
        _ => error,
    })?;
    if !parent.is_dir() {
        return Err(AppError::invalid_input("This isn't a folder.").with_detail(folder));
    }
    let relative = if folder.is_empty() {
        name.to_string()
    } else {
        format!("{folder}/{name}")
    };
    let target = in_project(root, &relative)?;
    match fs::symlink_metadata(&target) {
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(target),
        Err(error) => Err(AppError::io("Couldn't check this folder.", &error)),
        Ok(_) => Err(taken()),
    }
}

fn taken() -> AppError {
    AppError::new(
        ErrorCode::Conflict,
        "There is already a file or folder with this name.",
    )
}

/// A private folder for one tool, in DevLab's own data.
#[derive(Debug)]
pub struct Workspace {
    pub id: String,
    /// Empty at first. The tool starts here.
    pub dir: PathBuf,
}

/// Not allowed above the folder of `dotnet`: it can choose another .NET SDK (tested with
/// SDK 11.0.100: `dotnet new` follows it, but doesn't run a `Directory.Build.props`).
pub const DOTNET_REFUSED: &[&str] = &["global.json"];

/// Fails if one of these names exists in `dir` or a folder above it. A scan root can contain
/// DevLab's data, for example if it's the whole user folder.
pub fn check_above(dir: &Path, refused: &[&str]) -> AppResult<()> {
    let paths = dir
        .ancestors()
        .flat_map(|folder| refused.iter().map(move |name| folder.join(name)));
    for path in paths {
        // Anything that isn't clearly missing counts.
        let missing =
            fs::symlink_metadata(&path).is_err_and(|error| error.kind() == ErrorKind::NotFound);
        if !missing {
            return Err(AppError::invalid_input(
                "This would change how the tool works, so DevLab doesn't start it.",
            )
            .with_detail(path.display().to_string()));
        }
    }
    Ok(())
}

/// Creates an empty folder in `base`, which is DevLab's own.
pub fn create_workspace(base: &Path, refused: &[&str]) -> AppResult<Workspace> {
    fs::create_dir_all(base)
        .map_err(|error| AppError::io("Couldn't create a folder to work in.", &error))?;
    let base = dunce::canonicalize(base)
        .map_err(|error| AppError::io("Couldn't open the folder to work in.", &error))?;
    check_above(&base, refused)?;
    let id = uuid::Uuid::new_v4().to_string();
    let dir = base.join(&id);
    fs::create_dir(&dir)
        .map_err(|error| AppError::io("Couldn't create a folder to work in.", &error))?;
    Ok(Workspace { id, dir })
}

/// A private folder that is still there. `id` comes from the webview.
pub fn leftover(base: &Path, id: &str) -> AppResult<PathBuf> {
    // The exact form, so it can't be a path.
    let valid = uuid::Uuid::parse_str(id).is_ok_and(|parsed| parsed.to_string() == id);
    if !valid {
        return Err(AppError::invalid_input("DevLab doesn't know this folder."));
    }
    let base = dunce::canonicalize(base)
        .map_err(|error| AppError::io("Couldn't find this folder.", &error))?;
    let dir = in_project(&base, id)?;
    match fs::symlink_metadata(&dir) {
        Ok(metadata) if metadata.is_dir() => Ok(dir),
        Ok(_) => Err(AppError::invalid_input("This isn't a folder.")),
        Err(error) => Err(AppError::io("Couldn't find this folder.", &error)),
    }
}

/// Removes the folder if it's empty. Returns whether something is left in it.
pub fn discard_empty(workspace: &Workspace) -> bool {
    // `remove_dir` never removes contents.
    fs::remove_dir(&workspace.dir).is_err() && workspace.dir.exists()
}

/// What a tool created, relative to its folder.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Created {
    /// Parents first.
    folders: Vec<PathBuf>,
    files: Vec<PathBuf>,
}

/// Lists what the tool created. Fails for links, special files and git's own files: a
/// repository has settings that can run programs.
pub fn check_result(workspace: &Workspace, name: &str) -> AppResult<Created> {
    let mut entries = fs::read_dir(&workspace.dir)
        .map_err(|error| AppError::io("Couldn't read what the tool created.", &error))?;
    let only = entries.next().and_then(Result::ok);
    let is_project = only.is_some_and(|entry| entry.file_name() == name);
    if !is_project || entries.next().is_some() {
        return Err(unexpected("It didn't create exactly one folder.", name));
    }
    let project = workspace.dir.join(name);
    let is_dir = fs::symlink_metadata(&project).is_ok_and(|metadata| metadata.is_dir());
    if !is_dir || dunce::canonicalize(&project).ok().as_ref() != Some(&project) {
        return Err(unexpected("The project isn't a real folder.", name));
    }
    let created = list_all(&project)?;
    if created.files.is_empty() {
        return Err(unexpected("The project is empty.", name));
    }
    Ok(created)
}

/// Everything in `dir`, which has to be a real folder. Fails for links, special files and
/// git's own files, and if there's too much.
pub(super) fn list_all(dir: &Path) -> AppResult<Created> {
    let mut created = Created::default();
    let mut bytes = 0;
    list(dir, Path::new(""), 0, &mut created, &mut bytes)?;
    Ok(created)
}

fn unexpected(message: &str, detail: &str) -> AppError {
    AppError::new(
        ErrorCode::LaunchFailed,
        format!("The tool did something unexpected. {message}"),
    )
    .with_detail(detail)
}

fn list(
    root: &Path,
    relative: &Path,
    depth: usize,
    created: &mut Created,
    bytes: &mut u64,
) -> AppResult<()> {
    let dir = root.join(relative);
    let failed = |error: &io::Error| AppError::io("Couldn't read what the tool created.", error);
    let entries = read_entries(&dir).map_err(|error| failed(&error))?;
    // `read_entries` leaves out links and names that can't be read. Here, they count.
    let all = fs::read_dir(&dir).map_err(|error| failed(&error))?.count();
    if entries.len() != all {
        let detail = relative.display().to_string();
        return Err(unexpected("It created a link or an unusual name.", &detail));
    }
    for entry in entries {
        let path = relative.join(&entry.name);
        let detail = path.display().to_string();
        if is_git_name(&entry.name) {
            return Err(unexpected("It created a git repository.", &detail));
        }
        if entry.is_dir && depth < MAX_DEPTH {
            created.folders.push(path.clone());
            list(root, &path, depth + 1, created, bytes)?;
        } else if entry.is_file {
            let metadata = fs::symlink_metadata(&entry.path).map_err(|error| failed(&error))?;
            *bytes += metadata.len();
            created.files.push(path);
        } else {
            return Err(unexpected("It created something unusual.", &detail));
        }
        if created.files.len() + created.folders.len() > MAX_FILES || *bytes > MAX_BYTES {
            return Err(unexpected("The project is too large.", &detail));
        }
    }
    Ok(())
}

/// Copies the project next to `target`, then renames the copy. So a project that isn't
/// complete never has its final name, also when the two are on different drives. `target`
/// comes from [`check_target`], which has to be called again right before this.
///
/// If the name was taken in the same instant, nothing is replaced, except that on macOS an
/// empty folder could be.
pub fn place(workspace: &Workspace, name: &str, created: &Created, target: &Path) -> AppResult<()> {
    let source = workspace.dir.join(name);
    let parent = target
        .parent()
        .ok_or_else(|| AppError::invalid_input("This folder can't be used."))?;
    if is_within(parent, &workspace.dir) || is_within(&workspace.dir, target) {
        return Err(AppError::not_allowed("This folder can't be used."));
    }
    // Hidden, so a scan doesn't find it.
    let copy = parent.join(format!(".devlab-new-{}", workspace.id));
    let failed = |error: &io::Error| {
        AppError::io("Couldn't copy the project to its folder.", error)
            .with_detail(format!("{}: {error}", parent.display()))
    };
    fs::create_dir(&copy).map_err(|error| failed(&error))?;
    let result = copy_all(&source, &copy, created, Path::to_path_buf)
        .map_err(|error| failed(&error))
        .and_then(|()| {
            if fs::symlink_metadata(target).is_ok() {
                return Err(taken());
            }
            fs::rename(&copy, target).map_err(|error| {
                if fs::symlink_metadata(target).is_ok() {
                    taken()
                } else {
                    failed(&error)
                }
            })
        });
    match &result {
        Ok(()) => {
            remove_own(&source, created);
            let _ = fs::remove_dir(&workspace.dir);
        }
        Err(_) => remove_own(&copy, created),
    }
    result
}

/// Copies what was listed to `copy`, with new relative paths from `rename`.
pub(super) fn copy_all(
    source: &Path,
    copy: &Path,
    created: &Created,
    rename: impl Fn(&Path) -> PathBuf,
) -> io::Result<()> {
    for folder in &created.folders {
        fs::create_dir(copy.join(rename(folder)))?;
    }
    for file in &created.files {
        let (from, to) = (source.join(file), copy.join(rename(file)));
        // Never through a link, and never over another file.
        if !fs::symlink_metadata(&from)?.is_file() {
            return Err(io::Error::other("A file was replaced."));
        }
        let mut input = File::open(&from)?;
        let mut output = OpenOptions::new().write(true).create_new(true).open(&to)?;
        let copied = io::copy(&mut input, &mut output)?;
        output.sync_all()?;
        let metadata = input.metadata()?;
        if copied != metadata.len() {
            return Err(io::Error::other("A file changed while it was copied."));
        }
        #[cfg(unix)]
        fs::set_permissions(&to, metadata.permissions())?;
    }
    Ok(())
}

/// Removes only DevLab's own copies of these files, one by one, and then the folders that
/// are empty. Anything else stays, and so do its folders.
fn remove_own(dir: &Path, created: &Created) {
    for file in &created.files {
        let _ = fs::remove_file(dir.join(file));
    }
    for folder in created.folders.iter().rev() {
        let _ = fs::remove_dir(dir.join(folder));
    }
    let _ = fs::remove_dir(dir);
}

#[cfg(test)]
#[path = "create_tests.rs"]
mod tests;
