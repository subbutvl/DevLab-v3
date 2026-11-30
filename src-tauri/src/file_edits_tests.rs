use super::*;
use crate::files::{open, Content};
use tempfile::TempDir;

struct Fixture {
    _dir: TempDir,
    base: PathBuf,
    project: PathBuf,
}

/// <tmp>/project/{notes.md, src/, .git/config} and <tmp>/outside/secret.txt.
fn fixture() -> Fixture {
    let dir = tempfile::tempdir().unwrap();
    let base = dunce::canonicalize(dir.path()).unwrap();
    let project = base.join("project");
    fs::create_dir_all(project.join("src")).unwrap();
    fs::create_dir_all(project.join(".git")).unwrap();
    fs::create_dir_all(base.join("outside")).unwrap();
    fs::write(project.join("notes.md"), "old").unwrap();
    fs::write(project.join(".git").join("config"), "config").unwrap();
    fs::write(base.join("outside").join("secret.txt"), "secret").unwrap();
    Fixture {
        _dir: dir,
        base,
        project,
    }
}

impl Fixture {
    fn read(&self, name: &str) -> Vec<u8> {
        fs::read(self.project.join(name)).unwrap()
    }

    fn version(&self, name: &str) -> String {
        version_of(&self.read(name))
    }

    fn names(&self) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(&self.project)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        names.sort();
        names
    }
}

/// A junction on Windows, because symlinks need extra rights there.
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

fn code<T: std::fmt::Debug>(result: AppResult<T>) -> ErrorCode {
    result.unwrap_err().code
}

const BLOCKED: &[&str] = &[
    ".git/config",
    ".GIT/config",
    "git~1/config",
    ".git/hooks/new.txt",
    "link/secret.txt",
    "../outside/secret.txt",
    "src/../notes.md",
    "/notes.md",
    "",
];

#[test]
fn nothing_can_change_git_links_or_other_folders() {
    let f = fixture();
    link_dir(&f.base.join("outside"), &f.project.join("link"));
    for path in BLOCKED {
        for expected in [None, Some("x")] {
            assert!(
                save(&f.project, path, "evil", expected).is_err(),
                "save {path:?}"
            );
        }
        assert!(
            rename(&f.project, path, "x.txt", &[]).is_err(),
            "rename {path:?}"
        );
        assert!(trash(&f.project, path, &[]).is_err(), "trash {path:?}");
    }
    for folder in [".git", ".GIT", ".git/hooks", "link", "..", "src/..", "/"] {
        for kind in [NewKind::File, NewKind::Folder] {
            let result = create(&f.project, folder, "new.txt", kind);
            assert!(result.is_err(), "create in {folder:?}");
        }
    }
    // The link itself can't be changed either.
    assert_eq!(
        code(rename(&f.project, "link", "x", &[])),
        ErrorCode::NotAllowed
    );
    assert_eq!(code(trash(&f.project, "link", &[])), ErrorCode::NotAllowed);
    assert_eq!(code(trash(&f.project, ".git", &[])), ErrorCode::NotAllowed);

    assert_eq!(f.read(".git/config"), b"config");
    let secret = f.base.join("outside").join("secret.txt");
    assert_eq!(fs::read_to_string(secret).unwrap(), "secret");
    assert_eq!(f.names(), [".git", "link", "notes.md", "src"]);
}

#[test]
fn keeps_line_endings_and_the_bom() {
    let f = fixture();
    for (before, after) in [
        (&b"a\nb\n"[..], &b"x\ny\n"[..]),
        (b"a\r\nb\r\n", b"x\r\ny\r\n"),
        (b"\xEF\xBB\xBFa\r\nb", b"\xEF\xBB\xBFx\r\ny\r\n"),
        (b"one line", b"x\ny\n"),
        (b"", b"x\ny\n"),
    ] {
        fs::write(f.project.join("notes.md"), before).unwrap();
        let version = f.version("notes.md");
        let saved = save(&f.project, "notes.md", "x\ny\n", Some(&version)).unwrap();
        assert_eq!(f.read("notes.md"), after);
        // The new version works for the next save, and is what opening it gives.
        assert_eq!(saved.version, f.version("notes.md"));
        assert_eq!(saved.size_bytes, after.len() as u64);
    }
    assert_eq!(f.names(), [".git", "notes.md", "src"]); // no temporary files
}

#[test]
fn never_overwrites_changes_unless_told_to() {
    let f = fixture();
    let version = f.version("notes.md");
    fs::write(f.project.join("notes.md"), "new").unwrap(); // the same length
    let error = save(&f.project, "notes.md", "mine", Some(&version)).unwrap_err();
    assert_eq!(error.code, ErrorCode::Conflict);
    assert_eq!(f.read("notes.md"), b"new");
    save(&f.project, "notes.md", "mine", None).unwrap();
    assert_eq!(f.read("notes.md"), b"mine");

    let version = f.version("notes.md");
    fs::remove_file(f.project.join("notes.md")).unwrap();
    let error = save(&f.project, "notes.md", "mine", Some(&version)).unwrap_err();
    assert_eq!(error.code, ErrorCode::Conflict);
    assert_eq!(f.names(), [".git", "src"]);
    save(&f.project, "notes.md", "again", None).unwrap();
    assert_eq!(f.read("notes.md"), b"again");
}

#[test]
fn edits_only_some_types_up_to_the_limit() {
    let f = fixture();
    for name in [
        "a.MD",
        "a.markdown",
        "a.json",
        "a.yaml",
        "a.yml",
        "a.toml",
        "a.txt",
        ".env",
        ".env.local",
        ".ENV",
    ] {
        assert!(is_editable_type(name), "{name}");
    }
    for name in [
        "a.sh",
        "a.bat",
        "a.cmd",
        "a.ps1",
        "a.js",
        "a.ts",
        "a.exe",
        "a.md.exe",
        "a.txt.bat",
        "Makefile",
        "md",
        ".gitattributes",
        ".envrc",
        "a.env.sh",
        "",
    ] {
        assert!(!is_editable_type(name), "{name}");
        if !name.is_empty() {
            let error = save(&f.project, name, "x", None).unwrap_err();
            assert_eq!(error.code, ErrorCode::InvalidInput, "{name}");
        }
    }

    let limit = usize::try_from(MAX_TEXT_BYTES).unwrap();
    save(&f.project, "full.txt", &"a".repeat(limit), None).unwrap();
    for text in ["a".repeat(limit + 1), "a\0b".into(), "a\r\nb".into()] {
        let error = save(&f.project, "notes.md", &text, None).unwrap_err();
        assert_eq!(error.code, ErrorCode::InvalidInput);
    }
    // Windows line endings make it longer.
    fs::write(f.project.join("notes.md"), "a\r\nb").unwrap();
    assert!(save(&f.project, "notes.md", &"\n".repeat(limit / 2 + 1), None).is_err());
    assert_eq!(f.read("notes.md"), b"a\r\nb");
    assert!(save(&f.project, "src", "x", None).is_err());
}

#[test]
fn says_which_files_are_locked() {
    let f = fixture();
    let locked_by = |name: &str, bytes: &[u8]| {
        fs::write(f.project.join(name), bytes).unwrap();
        match open(&f.project, name).unwrap().content {
            Content::Text {
                locked, version, ..
            } => {
                assert_eq!(version, version_of(bytes));
                locked
            }
            other => panic!("{other:?}"),
        }
    };
    assert_eq!(locked_by("a.md", b"a\nb\n"), None);
    assert_eq!(locked_by("a.md", b"\xEF\xBB\xBFa\r\nb\r\n"), None);
    assert_eq!(locked_by("a.rs", b"a"), Some(Locked::Type));
    for mixed in [&b"a\r\nb\n"[..], b"a\nb\r\n", b"a\rb", b"a\r", b"a\r\r\n"] {
        assert_eq!(locked_by("a.md", mixed), Some(Locked::MixedLineEndings));
    }

    let file = f.project.join("fixed.md");
    fs::write(&file, "x").unwrap();
    let mut permissions = fs::metadata(&file).unwrap().permissions();
    permissions.set_readonly(true);
    fs::set_permissions(&file, permissions.clone()).unwrap();
    let Content::Text { locked, .. } = open(&f.project, "fixed.md").unwrap().content else {
        panic!("not text");
    };
    assert_eq!(locked, Some(Locked::ReadOnly));
    assert!(save(&f.project, "fixed.md", "y", None).is_err());
    assert_eq!(f.read("fixed.md"), b"x");
    #[allow(clippy::permissions_set_readonly_false)] // so the folder can be removed
    permissions.set_readonly(false);
    fs::set_permissions(&file, permissions).unwrap();
}

#[cfg(unix)]
#[test]
fn keeps_private_files_private() {
    use std::os::unix::fs::PermissionsExt;
    let f = fixture();
    let env = f.project.join(".env");
    fs::write(&env, "A=1").unwrap();
    fs::set_permissions(&env, fs::Permissions::from_mode(0o600)).unwrap();
    save(&f.project, ".env", "A=2", None).unwrap();
    let mode = fs::metadata(&env).unwrap().permissions().mode();
    assert_eq!(mode & 0o777, 0o600);
}

#[test]
fn creates_files_and_folders_without_overwriting() {
    let f = fixture();
    let new = |folder: &str, name: &str, kind| create(&f.project, folder, name, kind);
    assert_eq!(new("src", "a.ts", NewKind::File).unwrap(), "src/a.ts");
    assert_eq!(new("", "docs", NewKind::Folder).unwrap(), "docs");
    assert_eq!(f.read("src/a.ts"), b"");

    for kind in [NewKind::File, NewKind::Folder] {
        assert_eq!(code(new("", "notes.md", kind)), ErrorCode::Conflict);
        assert_eq!(code(new("", "src", kind)), ErrorCode::Conflict);
    }
    assert_eq!(f.read("notes.md"), b"old");
    assert_eq!(code(new("gone", "a", NewKind::File)), ErrorCode::NotFound);
    assert!(new("notes.md", "a", NewKind::File).is_err());
}

#[test]
fn renames_without_overwriting() {
    let f = fixture();
    let change = |from: &str, name: &str| rename(&f.project, from, name, &[]);
    fs::write(f.project.join("src").join("a.txt"), "a").unwrap();
    fs::write(f.project.join("src").join("b.txt"), "b").unwrap();
    fs::create_dir(f.project.join("empty")).unwrap();

    assert_eq!(change("src/a.txt", "c.txt").unwrap(), "src/c.txt");
    assert_eq!(code(change("src/c.txt", "b.txt")), ErrorCode::Conflict);
    // Some systems replace an empty folder.
    assert_eq!(code(change("src", "empty")), ErrorCode::Conflict);
    assert_eq!(code(change("notes.md", "src")), ErrorCode::Conflict);
    assert_eq!(f.read("src/b.txt"), b"b");
    assert_eq!(f.read("src/c.txt"), b"a");

    assert_eq!(change("notes.md", "notes.md").unwrap(), "notes.md");
    assert_eq!(change("notes.md", "NOTES.md").unwrap(), "NOTES.md");
    assert_eq!(f.names(), [".git", "NOTES.md", "empty", "src"]);
    assert_eq!(change("src", "lib").unwrap(), "lib");
    assert_eq!(code(change("gone", "x")), ErrorCode::NotFound);
    for name in ["../x", "lib/x", ".git", "", "NUL"] {
        assert_eq!(
            code(change("lib", name)),
            ErrorCode::InvalidInput,
            "{name:?}"
        );
    }
}

#[cfg(unix)]
#[test]
fn never_overwrites_a_link_that_leads_nowhere() {
    let f = fixture();
    std::os::unix::fs::symlink("/nowhere", f.project.join("broken.md")).unwrap();
    assert!(rename(&f.project, "notes.md", "broken.md", &[]).is_err());
    assert!(create(&f.project, "", "broken.md", NewKind::File).is_err());
    assert!(save(&f.project, "broken.md", "x", None).is_err());
    assert_eq!(f.read("notes.md"), b"old");
    assert!(fs::symlink_metadata(f.project.join("broken.md")).is_ok());
}

#[test]
fn protects_the_project_and_scan_roots() {
    let f = fixture();
    let nested = f.project.join("src").join("nested");
    fs::create_dir_all(&nested).unwrap();
    for (path, roots) in [
        ("", vec![]),
        ("src", vec![nested.clone()]),
        ("src/nested", vec![f.base.clone(), nested.clone()]),
    ] {
        assert_eq!(
            code(rename(&f.project, path, "x", &roots)),
            ErrorCode::NotAllowed,
            "{path}"
        );
        assert_eq!(
            code(trash(&f.project, path, &roots)),
            ErrorCode::NotAllowed,
            "{path}"
        );
    }
    assert!(nested.exists());
}

#[test]
fn checks_names() {
    let max = "a".repeat(MAX_NAME_CHARS);
    for name in [
        "a",
        "a.b",
        ".env",
        ".gitignore",
        "über.md",
        "CONSOLE",
        "com10",
        "COM",
        "nul1",
        "a b",
        &max,
    ] {
        assert!(check_name(name).is_ok(), "{name:?}");
    }
    let long = "a".repeat(MAX_NAME_CHARS + 1);
    for name in [
        "", ".", "..", "a/b", "a\\b", "a:b", "a*", "a?", "a\"", "<a", "a>", "a|b", "a\nb", "a\0",
        "a.", "a ", " a", "CON", "con.txt", "NUL .txt", "aux", "PRN.a.b", "COM1", "lpt9.md",
        "COM¹", "COM0", "CONIN$", ".git", ".GIT", "git~1", &long,
    ] {
        assert_eq!(code(check_name(name)), ErrorCode::InvalidInput, "{name:?}");
    }
}

#[test]
fn counts_what_would_be_deleted_without_following_links() {
    let f = fixture();
    let src = f.project.join("src");
    fs::create_dir_all(src.join("a").join("b")).unwrap();
    fs::write(src.join("a").join("1.txt"), "").unwrap();
    fs::write(src.join("2.txt"), "").unwrap();
    link_dir(&f.base.join("outside"), &src.join("link"));
    let found = contents(&f.project, "src").unwrap();
    assert_eq!((found.files, found.folders), (3, 2)); // a link counts as a file
    assert!(!found.more && !found.repository);

    fs::create_dir(src.join("a").join(".git")).unwrap();
    assert!(contents(&f.project, "src").unwrap().repository);
    assert_eq!(contents(&f.project, "notes.md").unwrap().files, 1);
    assert!(contents(&f.project, ".git").is_err());
}
