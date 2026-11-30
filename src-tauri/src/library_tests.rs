use super::*;
use tauri::async_runtime::block_on;
use tempfile::TempDir;

struct Setup {
    _dir: TempDir,
    base: PathBuf,
    library: PathBuf,
}

impl Setup {
    /// A new library, made as in the app.
    fn new() -> Self {
        let setup = Self::empty();
        let folder = check_new(&setup.library, &[]).unwrap();
        block_on(crate::git::init(&folder)).unwrap();
        write_new(&folder).unwrap();
        setup
    }

    fn empty() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        let library = base.join("my library");
        fs::create_dir(&library).unwrap();
        Self {
            _dir: dir,
            base,
            library,
        }
    }

    fn write(&self, path: &str, text: &str) {
        let file = self.library.join(path);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, text).unwrap();
    }

    fn read(&self, path: &str) -> String {
        fs::read_to_string(self.library.join(path)).unwrap()
    }

    fn version(&self, path: &str) -> String {
        match open(&self.library, path).unwrap().content {
            Content::Text { version, .. } => version,
            other => panic!("{other:?}"),
        }
    }

    /// Names in a folder, also hidden ones.
    fn names(&self, path: &str) -> Vec<String> {
        let mut names: Vec<_> = fs::read_dir(self.library.join(path))
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        names.sort();
        names
    }
}

fn item(slug: &str, file_name: &str) -> NewItem {
    NewItem {
        kind: "rules".into(),
        slug: slug.into(),
        json: "{}".into(),
        file_name: file_name.into(),
        text: "# Rules\n".into(),
    }
}

fn code<T: std::fmt::Debug>(result: AppResult<T>) -> ErrorCode {
    result.unwrap_err().code
}

fn link_folder(target: &Path, link: &Path) {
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

#[test]
fn creates_a_library_without_hooks() {
    let setup = Setup::new();
    let info = read_info(&setup.library).unwrap();
    assert_eq!((info.name.as_str(), info.version), ("my library", 1));
    assert_eq!(setup.names(""), [".git", ".gitattributes", "library.json"]);
    // Git's usual template has example hooks. A template can also have real ones.
    assert!(!setup.library.join(".git").join("hooks").exists());
    assert!(setup.read(".git/HEAD").contains("refs/heads/main"));
    assert_eq!(read_items(&setup.library).unwrap(), Items::default());
    assert_eq!(
        code(check_new(&setup.library, &[])),
        ErrorCode::InvalidInput
    );
}

#[test]
fn a_new_library_needs_an_empty_folder_outside_repositories() {
    let setup = Setup::empty();
    assert!(check_new(&setup.library, &[]).is_ok());
    setup.write(".DS_Store", "");
    assert!(check_new(&setup.library, &[]).is_ok());
    setup.write("notes.txt", "x");
    assert_eq!(
        code(check_new(&setup.library, &[])),
        ErrorCode::InvalidInput
    );

    let setup = Setup::empty();
    // Also with a file instead of a folder, as in a worktree.
    fs::write(setup.base.join(".git"), "gitdir: x").unwrap();
    assert_eq!(
        code(check_new(&setup.library, &[])),
        ErrorCode::InvalidInput
    );
}

#[test]
fn never_overlaps_scan_roots_or_devlabs_data() {
    let setup = Setup::new();
    let inside = setup.library.join("items");
    fs::create_dir(&inside).unwrap();
    for other in [&setup.library, &setup.base, &inside] {
        let forbidden = [other.clone()];
        let result = check_existing(&setup.library, &forbidden);
        assert_eq!(code(result), ErrorCode::InvalidInput, "{other:?}");
    }
    // A similar name isn't an overlap.
    let similar = setup.base.join("my library 2");
    fs::create_dir(&similar).unwrap();
    assert!(check_existing(&setup.library, std::slice::from_ref(&similar)).is_ok());

    let store = LibraryStore::load(setup.base.join("data").join("library.json"));
    assert!(store.check_root(&setup.base).is_ok()); // there is no library yet
    store.set(Some(setup.library.clone())).unwrap();
    for root in [&setup.library, &setup.base, &inside] {
        assert_eq!(code(store.check_root(root)), ErrorCode::InvalidInput);
    }
    assert!(store.check_root(&similar).is_ok());
    // Also if a root was added in another way.
    assert!(store.folder(std::slice::from_ref(&setup.base)).is_err());
}

#[test]
fn remembers_the_folder_and_checks_it_each_time() {
    let setup = Setup::new();
    let file = setup.base.join("data").join("library.json");
    let store = LibraryStore::load(file.clone());
    assert_eq!(code(store.folder(&[])), ErrorCode::NotFound);
    store.set(Some(setup.library.clone())).unwrap();
    assert_eq!(LibraryStore::load(file).folder(&[]).unwrap(), setup.library);

    // Moved away, and a link to another library in its place.
    let moved = setup.base.join("moved");
    fs::rename(&setup.library, &moved).unwrap();
    assert_eq!(code(store.folder(&[])), ErrorCode::NotFound);
    link_folder(&moved, &setup.library);
    assert_eq!(code(store.folder(&[])), ErrorCode::NotAllowed);
    store.set(None).unwrap();
    assert_eq!(code(store.folder(&[])), ErrorCode::NotFound);
    assert!(moved.join("library.json").exists());
}

#[test]
fn only_opens_real_libraries() {
    for text in [
        "",
        "not json",
        "[]",
        r#"{"version":2,"name":"x"}"#,
        r#"{"version":1}"#,
        &format!(r#"{{"version":1,"name":"{}"}}"#, "x".repeat(MAX_JSON_BYTES)),
    ] {
        let setup = Setup::new();
        setup.write("library.json", text);
        let result = check_existing(&setup.library, &[]);
        assert_eq!(code(result), ErrorCode::InvalidInput, "{:.40}", text);
    }
    let setup = Setup::new();
    fs::rename(setup.library.join(".git"), setup.base.join("elsewhere")).unwrap();
    assert!(check_existing(&setup.library, &[]).is_err());
    // A file, as in a worktree, can lead anywhere. So can a link.
    setup.write(".git", "gitdir: ../elsewhere");
    assert!(check_existing(&setup.library, &[]).is_err());
    fs::remove_file(setup.library.join(".git")).unwrap();
    link_folder(&setup.base.join("elsewhere"), &setup.library.join(".git"));
    assert!(check_existing(&setup.library, &[]).is_err());
}

#[test]
fn adds_items_completely_and_never_overwrites() {
    let setup = Setup::new();
    add(&setup.library, &item("claude-react", "CLAUDE.md")).unwrap();
    assert_eq!(setup.names("items/rules"), ["claude-react"]);
    assert_eq!(
        setup.names("items/rules/claude-react"),
        ["CLAUDE.md", "item.json"]
    );
    assert_eq!(
        setup.read("items/rules/claude-react/CLAUDE.md"),
        "# Rules\n"
    );

    let mut second = item("claude-react", "CLAUDE.md");
    second.text = "other".into();
    assert_eq!(code(add(&setup.library, &second)), ErrorCode::Conflict);
    assert_eq!(
        setup.read("items/rules/claude-react/CLAUDE.md"),
        "# Rules\n"
    );
    // Nothing is left behind, and an empty folder or a file isn't replaced either.
    fs::create_dir(setup.library.join("items/rules/empty")).unwrap();
    setup.write("items/rules/file", "x");
    for slug in ["empty", "file"] {
        let result = add(&setup.library, &item(slug, "a.md"));
        assert_eq!(code(result), ErrorCode::Conflict);
    }
    assert_eq!(
        setup.names("items/rules"),
        ["claude-react", "empty", "file"]
    );
    // Another type can have the same name.
    second.kind = "prompt".into();
    add(&setup.library, &second).unwrap();
    assert_eq!(read_items(&setup.library).unwrap().items.len(), 3);
}

#[test]
fn refuses_unsafe_names_types_and_texts() {
    let setup = Setup::new();
    let refused = |change: &dyn Fn(&mut NewItem)| {
        let mut new = item("ok", "ok.md");
        change(&mut new);
        assert_eq!(
            code(add(&setup.library, &new)),
            ErrorCode::InvalidInput,
            "{new:?}"
        );
    };
    for slug in [
        "",
        "A",
        "a b",
        "a/b",
        "../a",
        "..",
        ".a",
        "-a",
        "a.b",
        "ü",
        "con",
        "nul",
        "com1",
        &"x".repeat(MAX_SLUG + 1),
    ] {
        refused(&|new| new.slug = slug.to_string());
    }
    for kind in ["", "Rules", "../rules", "kits", "rules/x"] {
        refused(&|new| new.kind = kind.to_string());
    }
    for name in [
        "",
        "run.sh",
        "run.ps1",
        "a.js",
        "a.bat",
        "noextension",
        ".env",
        ".env.md",
        "a.env",
        "../a.md",
        "a/b.md",
        "con.md",
        "a:b.md",
        "item.json",
        "ITEM.json",
        "a.md ",
    ] {
        refused(&|new| new.file_name = name.to_string());
    }
    for json in ["", "[]", "{", "\"x\"", "{}\r\n"] {
        refused(&|new| new.json = json.to_string());
    }
    refused(&|new| new.json = format!("{{\"a\":\"{}\"}}", "x".repeat(MAX_JSON_BYTES)));
    refused(&|new| new.text = "a\0b".into());
    refused(&|new| new.text = "a\r\nb".into());
    refused(&|new| new.text = "x".repeat(1024 * 1024 + 1));
    assert_eq!(setup.names(""), [".git", ".gitattributes", "library.json"]);

    for name in [
        ".cursorrules",
        ".windsurfrules",
        ".mcp.json",
        "a.MDC",
        "b.toml",
    ] {
        let slug = format!("ok-{}", name.len());
        add(&setup.library, &item(&slug, name)).unwrap();
    }
}

#[test]
fn never_writes_through_links() {
    for place in ["items", "items/rules"] {
        let setup = Setup::new();
        let outside = setup.base.join("outside");
        fs::create_dir(&outside).unwrap();
        let link = setup.library.join(place);
        fs::create_dir_all(link.parent().unwrap()).unwrap();
        link_folder(&outside, &link);
        let result = add(&setup.library, &item("x", "a.md"));
        assert_eq!(code(result), ErrorCode::NotAllowed, "{place}");
        assert_eq!(fs::read_dir(&outside).unwrap().count(), 0, "{place}");
    }
}

#[test]
fn reads_items_but_never_links_or_git() {
    let setup = Setup::new();
    add(&setup.library, &item("good", "CLAUDE.md")).unwrap();
    setup.write("items/rules/good/more/deep.md", "x");
    setup.write("items/rules/good/.git/config", "x");
    setup.write("items/rules/good/run.sh", "x");
    setup.write("items/rules/no-details/a.md", "x");
    setup.write("items/rules/Bad Name/item.json", "{}");
    setup.write("items/rules/.devlab-temp/item.json", "{}");
    setup.write("items/unknown/x/item.json", "{}");
    let outside = setup.base.join("outside");
    fs::create_dir(&outside).unwrap();
    fs::write(outside.join("item.json"), "{}").unwrap();
    link_folder(&outside, &setup.library.join("items/rules/linked"));
    link_folder(&outside, &setup.library.join("items/rules/good/linked"));

    let found = read_items(&setup.library).unwrap().items;
    let names: Vec<_> = found.iter().map(|item| item.slug.as_str()).collect();
    assert_eq!(names, ["good", "no-details"]);
    assert_eq!(found[0].json.as_deref(), Some("{}"));
    let files: Vec<_> = found[0].files.iter().map(|f| f.path.as_str()).collect();
    assert_eq!(files, ["CLAUDE.md", "more/deep.md", "run.sh"]);
    assert_eq!((&found[1].json, &found[1].version), (&None, &None));

    for path in [
        "items/rules/linked/item.json",
        "items/rules/good/linked/item.json",
        "items/rules/good/.git/config",
        "items/rules/good/../../../library.json",
        "items/rules/good",
        "items/unknown/x/item.json",
        "library.json",
        ".git/config",
        "",
    ] {
        assert!(open(&setup.library, path).is_err(), "{path}");
        assert!(save(&setup.library, path, "{}", "x").is_err(), "{path}");
    }
}

#[test]
fn saves_only_what_was_opened() {
    let setup = Setup::new();
    add(&setup.library, &item("a", ".cursorrules")).unwrap();
    let path = "items/rules/a/.cursorrules";
    let first = setup.version(path);
    let saved = save(&setup.library, path, "new\n", &first).unwrap();
    assert_eq!(setup.read(path), "new\n");
    assert_eq!(saved.version, setup.version(path));
    let outdated = save(&setup.library, path, "lost", &first);
    assert_eq!(code(outdated), ErrorCode::Conflict);
    assert_eq!(setup.read(path), "new\n");
    assert_eq!(setup.names("items/rules/a"), [".cursorrules", "item.json"]);

    let details = "items/rules/a/item.json";
    let version = setup.version(details);
    assert!(save(&setup.library, details, "not json", &version).is_err());
    save(&setup.library, details, "{\"a\":1}", &version).unwrap();

    // Saving never creates a file, and scripts can't be changed.
    let missing = save(&setup.library, "items/rules/a/new.md", "x", "x");
    assert_eq!(code(missing), ErrorCode::Conflict);
    setup.write("items/rules/a/run.sh", "echo");
    let version = setup.version("items/rules/a/run.sh");
    let script = save(&setup.library, "items/rules/a/run.sh", "x", &version);
    assert_eq!(code(script), ErrorCode::InvalidInput);
}

#[test]
fn only_deletes_whole_items() {
    let setup = Setup::new();
    add(&setup.library, &item("a", "a.md")).unwrap();
    for (kind, slug) in [
        ("rules", ""),
        ("rules", ".."),
        ("", "a"),
        ("..", "items"),
        ("rules", "a/a.md"),
    ] {
        assert!(trash(&setup.library, kind, slug).is_err(), "{kind}/{slug}");
    }
    assert_eq!(
        code(trash(&setup.library, "rules", "gone")),
        ErrorCode::NotFound
    );
    assert_eq!(setup.names("items/rules"), ["a"]);
}
