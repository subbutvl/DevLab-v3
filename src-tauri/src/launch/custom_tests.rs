use super::*;
use std::fs;
use tempfile::TempDir;

struct Setup {
    _dir: TempDir,
    base: PathBuf,
    /// A scan root.
    root: PathBuf,
}

fn setup() -> Setup {
    let dir = tempfile::tempdir().unwrap();
    let base = dunce::canonicalize(dir.path()).unwrap();
    let root = base.join("root");
    fs::create_dir(&root).unwrap();
    Setup {
        _dir: dir,
        base,
        root,
    }
}

impl Setup {
    fn program(&self, name: &str) -> PathBuf {
        let path = self.base.join(name);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, "").unwrap();
        path
    }

    fn add(&self, new: NewApp, program: &Path) -> AppResult<CustomApp> {
        new.with_program(program, std::slice::from_ref(&self.root))
    }
}

fn new_app(kind: AppKind, args: &[&str]) -> NewApp {
    NewApp {
        kind,
        label: "My app".into(),
        args: args.iter().map(ToString::to_string).collect(),
    }
}

fn editor() -> NewApp {
    new_app(AppKind::Editor, &["{path}"])
}

#[test]
fn the_path_always_stays_inside_one_argument() {
    let s = setup();
    let program = s.program("edit.exe");
    let args = ["--new", "{path}", "--title={path} ({path})"];
    let app = s.add(new_app(AppKind::Editor, &args), &program).unwrap();

    let dir = Path::new("/code/x;calc & %PATH% \"q\" {path}");
    let plan = app.plan(dir, &[]).unwrap();
    let path = dir.to_string_lossy();
    let title = format!("--title={path} ({path})");
    assert_eq!(plan.args, ["--new", path.as_ref(), title.as_str()]);
    assert_eq!(plan.program, program);
    assert_eq!(plan.cwd, s.base, "editors start in their own folder");
}

#[test]
fn terminals_start_in_the_project() {
    let s = setup();
    let app = s
        .add(new_app(AppKind::Terminal, &[]), &s.program("term.exe"))
        .unwrap();
    let plan = app.plan(&s.root, &[]).unwrap();
    assert_eq!(plan.cwd, s.root);
    assert!(plan.args.is_empty());
}

#[test]
fn shells_cannot_use_the_path() {
    let s = setup();
    for name in [
        "cmd.exe",
        "PowerShell.EXE",
        "pwsh.exe",
        "bash.exe",
        "wt.exe",
    ] {
        let program = s.program(name);
        for args in [&["{path}"][..], &["/c", "cd {path}"], &["-d", "x{path}"]] {
            let error = s
                .add(new_app(AppKind::Terminal, args), &program)
                .unwrap_err();
            assert_eq!(error.code, ErrorCode::InvalidInput, "{name} {args:?}");
        }
        // Without it, they're fine.
        s.add(new_app(AppKind::Terminal, &["-l"]), &program)
            .unwrap();
    }
}

#[cfg(windows)]
#[test]
fn only_exe_files_are_allowed() {
    let s = setup();
    for name in [
        "a.cmd",
        "a.BAT",
        "a.com",
        "a.ps1",
        "a.lnk",
        "a.vbs",
        "a",
        "a.exe.bat",
    ] {
        let error = s.add(editor(), &s.program(name)).unwrap_err();
        assert_eq!(error.code, ErrorCode::InvalidInput, "{name}");
    }
    s.add(editor(), &s.program("a.EXE")).unwrap();
}

#[test]
fn programs_inside_scan_roots_are_refused_when_added_and_at_launch() {
    let s = setup();
    let inside = s.program("root/app/tool.exe");
    let error = s.add(editor(), &inside).unwrap_err();
    assert_eq!(error.code, ErrorCode::InvalidInput);

    // The folder became a scan root after the program was added.
    let program = s.program("tools/edit.exe");
    let app = s.add(editor(), &program).unwrap();
    app.plan(&s.root, std::slice::from_ref(&s.root)).unwrap();
    let roots = [s.root.clone(), s.base.join("tools")];
    let error = app.plan(&s.root, &roots).unwrap_err();
    assert_eq!(error.code, ErrorCode::InvalidInput);
}

#[test]
fn a_missing_or_wrong_program_is_refused() {
    let s = setup();
    let folder = s.base.join("folder.exe");
    fs::create_dir(&folder).unwrap();
    assert!(s.add(editor(), &folder).is_err());
    assert!(s.add(editor(), &s.base.join("missing.exe")).is_err());
    assert!(s.add(editor(), Path::new("relative.exe")).is_err());

    let program = s.program("edit.exe");
    let app = s.add(editor(), &program).unwrap();
    fs::remove_file(&program).unwrap();
    let error = app.plan(&s.root, &[]).unwrap_err();
    assert_eq!(error.code, ErrorCode::LaunchFailed);
}

/// The program's folder is swapped for a link to another folder.
#[test]
fn a_program_that_now_points_elsewhere_is_refused() {
    let s = setup();
    let app = s.add(editor(), &s.program("tools/edit.exe")).unwrap();
    s.program("evil/edit.exe");
    let tools = s.base.join("tools");
    fs::remove_dir_all(&tools).unwrap();

    #[cfg(unix)]
    std::os::unix::fs::symlink(s.base.join("evil"), &tools).unwrap();
    #[cfg(windows)]
    assert!(std::process::Command::new("cmd")
        .args(["/C", "mklink", "/J"])
        .arg(&tools)
        .arg(s.base.join("evil"))
        .stdout(std::process::Stdio::null())
        .status()
        .unwrap()
        .success());

    assert!(app.program.exists(), "the link leads to a real program");
    let error = app.plan(&s.root, &[]).unwrap_err();
    assert_eq!(error.code, ErrorCode::InvalidInput);
}

#[test]
fn rejects_bad_names_and_arguments() {
    let long = "x".repeat(MAX_ARG_CHARS + 1);
    let many = vec!["{path}"; MAX_ARGS + 1];
    for args in [
        &[][..],
        &["--new"],
        &["{path}", " "],
        &["{path}", &long],
        &many,
    ] {
        let result = new_app(AppKind::Editor, args).validate();
        assert!(result.is_err(), "{args:?}");
    }

    let too_long = "x".repeat(MAX_LABEL_CHARS + 1);
    for label in ["", "  ", too_long.as_str()] {
        let label = label.to_string();
        assert!(NewApp { label, ..editor() }.validate().is_err());
    }
    let label = "  Zed ".to_string();
    let valid = NewApp { label, ..editor() }.validate().unwrap();
    assert_eq!(valid.label, "Zed");
}

/// They could make the confirmation show something else than what runs.
#[test]
fn rejects_characters_that_could_disguise_the_command() {
    for c in [
        '\n', '\r', '\t', '\0', '\u{200B}', '\u{202E}', '\u{2066}', '\u{FEFF}',
    ] {
        let arg = format!("a{c}b");
        assert!(
            new_app(AppKind::Editor, &["{path}", &arg])
                .validate()
                .is_err(),
            "{c:?}"
        );
        assert!(
            NewApp {
                label: arg,
                ..editor()
            }
            .validate()
            .is_err(),
            "{c:?}"
        );
    }
}

#[test]
fn the_confirmation_shows_the_whole_command() {
    let s = setup();
    let program = s.program("edit.exe");
    let args = ["--flag with spaces", "{path}"];
    let app = s.add(new_app(AppKind::Editor, &args), &program).unwrap();
    let text = app.confirmation();
    for expected in [
        "custom editor called \"My app\"",
        &program.display().to_string(),
        "\n1.  --flag with spaces\n2.  {path}\n",
    ] {
        assert!(text.contains(expected), "{expected}\n---\n{text}");
    }
    assert!(app
        .display()
        .ends_with("edit.exe \"--flag with spaces\" {path}"));
}

#[test]
fn saves_removes_and_clears_apps() {
    let s = setup();
    let file = s.base.join("data").join("apps.json");
    let store = CustomApps::load(file.clone());
    let app = s.add(editor(), &s.program("edit.exe")).unwrap();
    store.add(app.clone()).unwrap();
    let saved = CustomApps::load(file.clone()).list().unwrap();
    assert_eq!(saved, vec![app.clone()]);

    store.remove(&app.id).unwrap();
    let error = store.remove(&app.id).unwrap_err();
    assert_eq!(error.code, ErrorCode::NotFound);

    for _ in 0..MAX_APPS {
        store.add(app.clone()).unwrap();
    }
    assert!(store.add(app).is_err());
    store.clear().unwrap();
    assert!(CustomApps::load(file).list().unwrap().is_empty());
}

#[test]
fn a_corrupt_file_is_moved_aside() {
    let s = setup();
    let file = s.base.join("apps.json");
    fs::write(&file, "{ nope").unwrap();
    assert!(CustomApps::load(file.clone()).list().unwrap().is_empty());
    assert!(file.with_extension("json.corrupt").exists());
}
