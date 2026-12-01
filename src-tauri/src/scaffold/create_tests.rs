use super::*;

struct Setup {
    _dir: tempfile::TempDir,
    root: PathBuf,
    /// DevLab's own folder.
    base: PathBuf,
    outside: PathBuf,
}

impl Setup {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let top = dunce::canonicalize(dir.path()).unwrap();
        let [root, base, outside] = ["root", "data", "outside"].map(|name| {
            let dir = top.join(name);
            fs::create_dir(&dir).unwrap();
            dir
        });
        Self {
            _dir: dir,
            root,
            base,
            outside,
        }
    }

    /// As if a tool had created "my-app".
    fn created(&self) -> Workspace {
        let workspace = create_workspace(&self.base, DOTNET_REFUSED).unwrap();
        let project = workspace.dir.join("my-app");
        fs::create_dir_all(project.join("src").join("deep")).unwrap();
        fs::create_dir(project.join("empty")).unwrap();
        fs::write(project.join("app.csproj"), "<Project />").unwrap();
        fs::write(project.join("src/deep/a.cs"), "class A {}").unwrap();
        fs::write(project.join(".gitignore"), "bin/\n").unwrap();
        workspace
    }
}

fn link_dir(target: &Path, link: &Path) {
    #[cfg(unix)]
    std::os::unix::fs::symlink(target, link).unwrap();
    #[cfg(windows)]
    assert!(std::process::Command::new("cmd")
        .args(["/C", "mklink", "/J"])
        .arg(link)
        .arg(target)
        .stdout(std::process::Stdio::null())
        .status()
        .unwrap()
        .success());
}

fn names(dir: &Path) -> Vec<String> {
    let mut names: Vec<_> = fs::read_dir(dir)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    names.sort();
    names
}

#[test]
fn only_allows_plain_names() {
    for name in ["a", "app", "my-app", "app2", "a1-b2-c3"] {
        assert!(check_name(name).is_ok(), "{name}");
    }
    for name in [
        "", "-", "-app", "--help", "app-", "my--app", "App", "my_app", "my app", "1app", ".", "..",
        "a/b", "a\\b", "a.b", "a;b", "a&b", "a%PATH%", "$(a)", "`a`", "a\nb", "a\0b", "é", "con",
        "nul", "com1", "lpt9", ".git",
    ] {
        assert!(check_name(name).is_err(), "{name:?}");
    }
    assert!(check_name(&"a".repeat(50)).is_ok());
    assert!(check_name(&"a".repeat(51)).is_err());
}

#[test]
fn the_target_is_new_and_in_an_existing_folder_of_the_root() {
    let setup = Setup::new();
    fs::create_dir_all(setup.root.join("apps/web")).unwrap();
    fs::create_dir(setup.root.join("taken")).unwrap();
    fs::write(setup.root.join("file"), "x").unwrap();
    let check = |folder: &str, name: &str| check_target(&setup.root, folder, name);
    assert_eq!(check("", "app").unwrap(), setup.root.join("app"));
    let nested = setup.root.join("apps").join("web").join("app");
    assert_eq!(check("apps/web", "app").unwrap(), nested);
    for (folder, name, code) in [
        ("", "taken", ErrorCode::Conflict),
        ("", "file", ErrorCode::Conflict),
        ("missing", "app", ErrorCode::NotFound),
        ("file", "app", ErrorCode::InvalidInput),
        ("..", "app", ErrorCode::InvalidInput),
        ("apps/../..", "app", ErrorCode::InvalidInput),
        ("/", "app", ErrorCode::InvalidInput),
        (".git", "app", ErrorCode::NotAllowed),
        ("", "../app", ErrorCode::InvalidInput),
        ("", "con", ErrorCode::InvalidInput),
    ] {
        let error = check(folder, name).unwrap_err();
        assert_eq!(error.code, code, "{folder:?} {name:?}");
    }
    // Windows and macOS usually ignore case.
    fs::create_dir(setup.root.join("Upper")).unwrap();
    if setup.root.join("upper").exists() {
        assert!(check("", "upper").is_err());
    }
}

#[test]
fn the_target_is_never_behind_a_link() {
    let setup = Setup::new();
    link_dir(&setup.outside, &setup.root.join("linked"));
    let error = check_target(&setup.root, "linked", "app").unwrap_err();
    assert_eq!(error.code, ErrorCode::NotAllowed);
    assert!(check_target(&setup.root, "", "linked").is_err());
}

#[test]
fn settings_above_the_private_folder_stop_everything() {
    let setup = Setup::new();
    let base = setup.root.join("profile").join("data");
    assert!(create_workspace(&base, DOTNET_REFUSED).is_ok());
    let before = names(&base);
    let settings = setup.root.join("global.json");
    fs::write(&settings, "{}").unwrap();
    let error = create_workspace(&base, DOTNET_REFUSED).unwrap_err();
    assert_eq!(error.code, ErrorCode::InvalidInput);
    assert_eq!(error.detail, Some(settings.display().to_string()));
    assert_eq!(names(&base), before);
}

#[test]
fn finds_only_its_own_leftovers() {
    let setup = Setup::new();
    let workspace = setup.created();
    assert_eq!(leftover(&setup.base, &workspace.id).unwrap(), workspace.dir);
    let upper = workspace.id.to_uppercase();
    let simple = workspace.id.replace('-', "");
    let other = uuid::Uuid::new_v4().to_string();
    for id in ["", ".", "..", "../outside", "home", &upper, &simple, &other] {
        assert!(leftover(&setup.base, id).is_err(), "{id:?}");
    }
    link_dir(&setup.outside, &setup.base.join(&other));
    let error = leftover(&setup.base, &other).unwrap_err();
    assert_eq!(error.code, ErrorCode::NotAllowed);
}

#[test]
fn only_empty_folders_are_discarded() {
    let setup = Setup::new();
    let empty = create_workspace(&setup.base, DOTNET_REFUSED).unwrap();
    assert!(!discard_empty(&empty));
    assert!(!empty.dir.exists());
    let full = setup.created();
    assert!(discard_empty(&full));
    assert!(full.dir.join("my-app/app.csproj").exists());
}

#[test]
fn moves_a_complete_project_into_place() {
    let setup = Setup::new();
    let workspace = setup.created();
    let created = check_result(&workspace, "my-app").unwrap();
    let target = check_target(&setup.root, "", "my-app").unwrap();
    place(&workspace, "my-app", &created, &target).unwrap();
    assert_eq!(names(&setup.root), ["my-app"]);
    assert_eq!(names(&target), [".gitignore", "app.csproj", "empty", "src"]);
    let text = fs::read_to_string(target.join("src/deep/a.cs")).unwrap();
    assert_eq!(text, "class A {}");
    assert!(names(&setup.base).is_empty());
}

#[cfg(unix)]
#[test]
fn keeps_permissions() {
    use std::os::unix::fs::PermissionsExt;
    let setup = Setup::new();
    let workspace = setup.created();
    let script = workspace.dir.join("my-app/run.sh");
    fs::write(&script, "#!/bin/sh\n").unwrap();
    fs::set_permissions(&script, fs::Permissions::from_mode(0o755)).unwrap();
    let created = check_result(&workspace, "my-app").unwrap();
    let target = setup.root.join("my-app");
    place(&workspace, "my-app", &created, &target).unwrap();
    let mode = fs::metadata(target.join("run.sh"))
        .unwrap()
        .permissions()
        .mode();
    assert_eq!(mode & 0o777, 0o755);
}

#[test]
fn never_replaces_something_that_appeared() {
    let setup = Setup::new();
    let workspace = setup.created();
    let created = check_result(&workspace, "my-app").unwrap();
    let target = setup.root.join("my-app");
    fs::create_dir(&target).unwrap();
    fs::write(target.join("mine.txt"), "keep").unwrap();
    let error = place(&workspace, "my-app", &created, &target).unwrap_err();
    assert_eq!(error.code, ErrorCode::Conflict);
    // DevLab's copy is gone, and what the tool created stays.
    assert_eq!(names(&setup.root), ["my-app"]);
    assert_eq!(names(&target), ["mine.txt"]);
    assert!(workspace.dir.join("my-app/src/deep/a.cs").exists());
}

#[test]
fn a_failed_copy_leaves_nothing_half_finished() {
    let setup = Setup::new();
    let workspace = setup.created();
    let created = check_result(&workspace, "my-app").unwrap();
    // It's gone after the check.
    fs::remove_file(workspace.dir.join("my-app/src/deep/a.cs")).unwrap();
    let target = setup.root.join("my-app");
    assert!(place(&workspace, "my-app", &created, &target).is_err());
    assert!(names(&setup.root).is_empty());
    assert!(workspace.dir.join("my-app/app.csproj").exists());
}

#[test]
fn cleaning_up_keeps_everything_it_does_not_know() {
    let setup = Setup::new();
    let workspace = setup.created();
    let created = check_result(&workspace, "my-app").unwrap();
    let late = workspace.dir.join("my-app/src/late.txt");
    fs::write(&late, "from another program").unwrap();
    let target = setup.root.join("my-app");
    place(&workspace, "my-app", &created, &target).unwrap();
    assert!(target.join("src/deep/a.cs").exists());
    assert_eq!(fs::read_to_string(&late).unwrap(), "from another program");
    assert!(!workspace.dir.join("my-app/app.csproj").exists());
}

#[test]
fn refuses_unexpected_results() {
    type Change = fn(&Setup, &Workspace);
    let changes: [(&str, Change); 7] = [
        ("nothing", |_, workspace| {
            fs::remove_dir_all(workspace.dir.join("my-app")).unwrap();
        }),
        ("another name", |_, workspace| {
            fs::rename(workspace.dir.join("my-app"), workspace.dir.join("other")).unwrap();
        }),
        ("something next to it", |_, workspace| {
            fs::write(workspace.dir.join("extra.txt"), "x").unwrap();
        }),
        ("only a file", |_, workspace| {
            fs::remove_dir_all(workspace.dir.join("my-app")).unwrap();
            fs::write(workspace.dir.join("my-app"), "x").unwrap();
        }),
        ("a repository", |_, workspace| {
            fs::create_dir(workspace.dir.join("my-app/src/.git")).unwrap();
        }),
        ("a link in it", |setup, workspace| {
            link_dir(&setup.outside, &workspace.dir.join("my-app").join("linked"));
        }),
        ("a link instead of it", |setup, workspace| {
            fs::write(setup.outside.join("a.txt"), "x").unwrap();
            fs::remove_dir_all(workspace.dir.join("my-app")).unwrap();
            link_dir(&setup.outside, &workspace.dir.join("my-app"));
        }),
    ];
    for (name, change) in changes {
        let setup = Setup::new();
        let workspace = setup.created();
        change(&setup, &workspace);
        let error = check_result(&workspace, "my-app").unwrap_err();
        assert_eq!(error.code, ErrorCode::LaunchFailed, "{name}");
    }
    let setup = Setup::new();
    let workspace = create_workspace(&setup.base, DOTNET_REFUSED).unwrap();
    fs::create_dir_all(workspace.dir.join("my-app/folder")).unwrap();
    assert!(check_result(&workspace, "my-app").is_err());
}

#[test]
fn refuses_too_many_files() {
    let setup = Setup::new();
    let workspace = setup.created();
    for number in 0..=MAX_FILES {
        fs::write(workspace.dir.join(format!("my-app/{number}.txt")), "").unwrap();
    }
    assert!(check_result(&workspace, "my-app").is_err());
}

#[test]
fn refuses_what_npm_tools_would_use_from_above() {
    for name in ["node_modules", "angular.json", ".angular.json"] {
        let setup = Setup::new();
        let base = setup.root.join("data/new-projects");
        let refused = crate::scaffold::npm::REFUSED;
        // Normal in a user folder, and `npm ci` ignores them there.
        fs::write(setup.root.join(".npmrc"), "").unwrap();
        fs::write(setup.root.join("package.json"), "{}").unwrap();
        assert!(check_above(&base, refused).is_ok());
        assert!(create_workspace(&base, refused).is_ok());

        fs::create_dir(setup.root.join(name)).unwrap();
        let error = check_above(&base, refused).unwrap_err();
        assert!(error.detail.unwrap().ends_with(name), "{name}");
        assert!(create_workspace(&base, refused).is_err(), "{name}");
    }
}
