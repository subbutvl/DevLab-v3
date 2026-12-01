use super::*;
use std::path::PathBuf;

struct Project {
    _dir: tempfile::TempDir,
    root: PathBuf,
    outside: PathBuf,
}

impl Project {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        let root = base.join("project");
        let outside = base.join("outside");
        fs::create_dir_all(root.join(".git")).unwrap();
        fs::create_dir_all(&outside).unwrap();
        Self {
            _dir: dir,
            root,
            outside,
        }
    }

    fn put(&self, path: &str, text: &str) -> String {
        let full = self.root.join(path);
        fs::create_dir_all(full.parent().unwrap()).unwrap();
        fs::write(full, text).unwrap();
        version_of(text.as_bytes())
    }

    fn read(&self, path: &str) -> String {
        fs::read_to_string(self.root.join(path)).unwrap()
    }

    /// A folder in the project that leads outside.
    fn link(&self, path: &str) {
        let link = self.root.join(path);
        #[cfg(unix)]
        std::os::unix::fs::symlink(&self.outside, &link).unwrap();
        #[cfg(windows)]
        assert!(std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(&link)
            .arg(&self.outside)
            .stdout(std::process::Stdio::null())
            .status()
            .unwrap()
            .success());
    }
}

fn file(path: &str, text: &str, expected: Option<&str>) -> FileWrite {
    FileWrite {
        path: path.to_string(),
        text: text.to_string(),
        expected: expected.map(str::to_string),
    }
}

fn is_empty(dir: &Path) -> bool {
    fs::read_dir(dir).unwrap().next().is_none()
}

#[test]
fn allows_the_usual_places_for_ai_files() {
    for path in [
        "CLAUDE.md",
        "AGENTS.md",
        ".cursorrules",
        ".windsurfrules",
        ".cursor/rules/base.mdc",
        ".github/copilot-instructions.md",
        ".claude/skills/pdf/SKILL.md",
        ".claude/agents/reviewer.md",
        "packages/web/CLAUDE.md",
        "docs/specs/template.yaml",
        "docs/specs/api/schema.json",
        ".mcp.json",
        ".cursor/mcp.json",
        ".vscode/mcp.json",
    ] {
        assert!(check_target(path).is_ok(), "{path}");
    }
}

#[test]
fn refuses_files_that_can_run_programs_and_unsafe_paths() {
    for path in [
        // Other tools run programs because of these.
        "package.json",
        "docs/package.json",
        "Cargo.toml",
        ".cargo/config.toml",
        "pyproject.toml",
        "requirements.txt",
        "CMakeLists.txt",
        ".vscode/tasks.json",
        ".vscode/settings.json",
        ".claude/settings.json",
        ".claude/settings.local.json",
        ".cursor/hooks.json",
        ".github/workflows/ci.yml",
        ".gitlab-ci.yml",
        "docker-compose.yaml",
        "sub/.mcp.json",
        "docs/specs/../../package.json",
        "docs/specs/run.sh",
        "docs/specs/run.ps1",
        "run.bat",
        "Makefile",
        ".env",
        ".env.md.local",
        ".npmrc",
        ".gitattributes",
        // DevLab's own file, and git's.
        ".devlab/kit.json",
        ".devlab/other.md",
        ".DEVLAB/x.md",
        ".git/hooks/x.md",
        ".GIT/x.md",
        "sub/.git/x.md",
        "git~1/x.md",
        ".git./x.md",
        ".git::$INDEX_ALLOCATION/x.md",
        // Not inside the project, or not the same everywhere.
        "",
        "/CLAUDE.md",
        "CLAUDE.md/",
        "../CLAUDE.md",
        "a/../../CLAUDE.md",
        "./CLAUDE.md",
        "a//CLAUDE.md",
        "C:/CLAUDE.md",
        "a\\..\\CLAUDE.md",
        "CLAUDE.md:stream.md",
        "nul.md",
        "con/CLAUDE.md",
        "CLAUDE.md ",
        "folder./CLAUDE.md",
        "a\0.md",
        // Placeholders.
        "{{project.name}}/CLAUDE.md",
        "docs/{{project.name}}.md",
    ] {
        assert!(check_target(path).is_err(), "{path:?}");
    }
    assert!(check_target(&format!("{}.md", "a/".repeat(12))).is_err());
    assert!(check_target(&format!("{}/a.md", "b".repeat(100).repeat(4))).is_err());
}

#[test]
fn creates_files_with_their_folders() {
    let project = Project::new();
    let files = [
        file("CLAUDE.md", "one\n", None),
        file(".claude/skills/pdf/SKILL.md", "two\n", None),
    ];
    let applied = apply(&project.root, &files).unwrap();
    assert_eq!(
        applied.written,
        ["CLAUDE.md", ".claude/skills/pdf/SKILL.md"]
    );
    assert!(applied.failed.is_none());
    assert_eq!(project.read(".claude/skills/pdf/SKILL.md"), "two\n");
}

#[test]
fn overwrites_only_what_the_user_saw_and_keeps_line_endings() {
    let project = Project::new();
    let version = project.put("CLAUDE.md", "old\r\nline\r\n");
    let files = [file("CLAUDE.md", "new\nline\n", Some(&version))];
    apply(&project.root, &files).unwrap();
    assert_eq!(project.read("CLAUDE.md"), "new\r\nline\r\n");
}

#[test]
fn one_conflict_stops_everything_before_anything_is_written() {
    let project = Project::new();
    let old = project.put("AGENTS.md", "as seen\n");
    project.put("AGENTS.md", "changed since\n");
    project.put("there.md", "appeared\n");
    project.put("blocker", "a file, not a folder");
    for (bad, code) in [
        (file("AGENTS.md", "x", Some(&old)), ErrorCode::Conflict),
        (file("there.md", "x", None), ErrorCode::Conflict),
        (file("gone.md", "x", Some(&old)), ErrorCode::Conflict),
        (file("new/../x.md", "x", None), ErrorCode::InvalidInput),
        (file("package.json", "{}", None), ErrorCode::InvalidInput),
        (file("bad.md", "a\rb", None), ErrorCode::InvalidInput),
        (file("bad.md", "a\0b", None), ErrorCode::InvalidInput),
    ] {
        let path = bad.path.clone();
        let files = [file("folder/first.md", "first", None), bad];
        let error = apply(&project.root, &files).unwrap_err();
        assert_eq!(error.code, code, "{path}");
        assert!(!project.root.join("folder").exists(), "{path}");
    }
    let files = [
        file("folder/first.md", "first", None),
        file("blocker/x.md", "x", None),
    ];
    assert!(apply(&project.root, &files).is_err());
    assert!(!project.root.join("folder").exists());
    assert_eq!(project.read("AGENTS.md"), "changed since\n");
    assert_eq!(project.read("there.md"), "appeared\n");
}

#[test]
fn refuses_folders_and_read_only_files() {
    let project = Project::new();
    fs::create_dir(project.root.join("folder.md")).unwrap();
    assert!(apply(&project.root, &[file("folder.md", "x", Some("v"))]).is_err());

    let version = project.put("fixed.md", "keep\n");
    let path = project.root.join("fixed.md");
    let writable = fs::metadata(&path).unwrap().permissions();
    let mut fixed = writable.clone();
    fixed.set_readonly(true);
    fs::set_permissions(&path, fixed).unwrap();
    assert!(apply(&project.root, &[file("fixed.md", "x", Some(&version))]).is_err());
    assert_eq!(project.read("fixed.md"), "keep\n");
    fs::set_permissions(&path, writable).unwrap();
}

#[test]
fn never_writes_through_links() {
    let project = Project::new();
    project.link("docs");
    project.link(".devlab");
    fs::create_dir(project.outside.join("specs")).unwrap();
    fs::write(project.outside.join("a.md"), "keep").unwrap();
    let version = version_of(b"keep");
    for bad in [
        file("docs/new.md", "x", None),
        file("docs/specs/new.json", "{}", None),
        file("docs/a.md", "x", Some(&version)),
    ] {
        let path = bad.path.clone();
        let error = apply(&project.root, &[bad]).unwrap_err();
        assert_eq!(error.code, ErrorCode::NotAllowed, "{path}");
    }
    let error = save_manifest(&project.root, "{}", None).unwrap_err();
    assert_eq!(error.code, ErrorCode::NotAllowed);
    assert!(is_empty(&project.outside.join("specs")));
    assert_eq!(
        fs::read_to_string(project.outside.join("a.md")).unwrap(),
        "keep"
    );
    assert!(!project.outside.join("new.md").exists());
    assert!(!project.outside.join("kit.json").exists());
}

#[test]
fn refuses_the_same_file_twice_and_files_in_files() {
    let project = Project::new();
    for pair in [
        ["CLAUDE.md", "claude.md"],
        ["a.md", "a.md/b.md"],
        ["A.md/x/b.md", "a.md"],
    ] {
        let files = pair.map(|path| file(path, "x", None));
        assert!(apply(&project.root, &files).is_err(), "{pair:?}");
    }
    let many: Vec<_> = (0..=MAX_FILES)
        .map(|number| file(&format!("{number}.md"), "x", None))
        .collect();
    assert!(apply(&project.root, &many).is_err());
    assert!(apply(&project.root, &[]).is_err());
    assert!(!project.root.join("0.md").exists());
}

#[test]
fn says_what_was_written_if_a_later_file_fails() {
    let project = Project::new();
    let files = ["first.md", "second.md", "third.md"].map(|path| file(path, "x", None));
    let applied = write_all(&files, |file| {
        if file.path == "second.md" {
            // Another program creates it after the check.
            project.put("second.md", "theirs\n");
        }
        write(&project.root, file)
    });
    assert_eq!(applied.written, ["first.md"]);
    let failed = applied.failed.unwrap();
    assert_eq!(failed.path, "second.md");
    assert_eq!(failed.error.code, ErrorCode::Conflict);
    assert_eq!(project.read("second.md"), "theirs\n");
    assert!(!project.root.join("third.md").exists());
}

#[test]
fn checks_links_and_versions_again_right_before_writing() {
    let project = Project::new();
    let version = project.put("a.md", "seen\n");
    project.put("a.md", "changed\n");
    project.link("docs");
    for bad in [
        file("a.md", "x", Some(&version)),
        file("docs/new.md", "x", None),
        file("docs/specs/new.md", "x", None),
    ] {
        assert!(write(&project.root, &bad).is_err(), "{}", bad.path);
    }
    assert_eq!(project.read("a.md"), "changed\n");
    assert!(is_empty(&project.outside));
}

#[test]
fn saves_the_kit_file_only_if_it_is_as_expected() {
    let project = Project::new();
    for bad in ["", "[]", "not json", "{\"a\":1}\r\n"] {
        assert!(save_manifest(&project.root, bad, None).is_err(), "{bad:?}");
    }
    assert!(!project.root.join(".devlab").exists());

    let first = save_manifest(&project.root, "{\"version\":1}\n", None).unwrap();
    assert_eq!(project.read(MANIFEST), "{\"version\":1}\n");
    let again = save_manifest(&project.root, "{}", None).unwrap_err();
    assert_eq!(again.code, ErrorCode::Conflict);

    let second = save_manifest(&project.root, "{\"version\":2}\n", Some(&first.version)).unwrap();
    let stale = save_manifest(&project.root, "{}", Some(&first.version)).unwrap_err();
    assert_eq!(stale.code, ErrorCode::Conflict);
    assert_eq!(project.read(MANIFEST), "{\"version\":2}\n");
    assert_eq!(second.version, version_of(b"{\"version\":2}\n"));
}
