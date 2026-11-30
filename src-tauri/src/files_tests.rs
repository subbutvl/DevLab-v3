use super::*;
use crate::error::ErrorCode;
use tempfile::TempDir;

struct Fixture {
    _dir: TempDir,
    base: PathBuf,
    project: PathBuf,
}

/// <tmp>/project/{src/a.txt, .git/config} and <tmp>/outside/secret.txt.
fn fixture() -> Fixture {
    let dir = tempfile::tempdir().unwrap();
    let base = dunce::canonicalize(dir.path()).unwrap();
    let project = base.join("project");
    fs::create_dir_all(project.join("src")).unwrap();
    fs::create_dir_all(project.join(".git")).unwrap();
    fs::create_dir_all(base.join("outside")).unwrap();
    fs::write(project.join("src").join("a.txt"), "hello").unwrap();
    fs::write(project.join(".git").join("config"), "token").unwrap();
    fs::write(base.join("outside").join("secret.txt"), "secret").unwrap();
    Fixture {
        _dir: dir,
        base,
        project,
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

fn names(listing: &Listing) -> Vec<&str> {
    listing.entries.iter().map(|e| e.name.as_str()).collect()
}

fn content(f: &Fixture, name: &str, bytes: &[u8]) -> Content {
    fs::write(f.project.join(name), bytes).unwrap();
    open(&f.project, name).unwrap().content
}

fn text_of(content: Content) -> Option<String> {
    match content {
        Content::Text { text, .. } => Some(text),
        _ => None,
    }
}

#[test]
fn accepts_only_plain_paths_inside_the_project() {
    let f = fixture();
    let a = f.project.join("src").join("a.txt");
    assert_eq!(in_project(&f.project, "").unwrap(), f.project);
    assert_eq!(in_project(&f.project, "src/a.txt").unwrap(), a);

    for bad in [
        "..",
        "../outside/secret.txt",
        "src/../../outside/secret.txt",
        "src/..",
        "./src",
        "src//a.txt",
        "/src",
        "src/",
        "/etc/passwd",
        "src/a\0.txt",
    ] {
        let error = in_project(&f.project, bad).unwrap_err();
        assert_eq!(error.code, ErrorCode::InvalidInput, "{bad:?}");
    }
}

#[cfg(windows)]
#[test]
fn refuses_windows_drives_streams_and_backslashes() {
    let f = fixture();
    for bad in [
        r"..\outside\secret.txt",
        r"src\a.txt",
        r"C:\Windows\win.ini",
        "C:/Windows/win.ini",
        "C:",
        "src/a.txt:stream",
        "src/a.txt::$DATA",
        r"\\localhost\c$\Windows\win.ini",
        "//localhost/c$/Windows/win.ini",
    ] {
        let error = in_project(&f.project, bad).unwrap_err();
        assert_eq!(error.code, ErrorCode::InvalidInput, "{bad:?}");
    }
}

#[test]
fn refuses_everything_in_git_folders() {
    let f = fixture();
    for bad in [
        ".git",
        ".git/config",
        ".GIT/config",
        ".git./config",
        ".git /config",
        ".git. . /config",
        "git~1/config",
        "GIT~1",
        ".git::$INDEX_ALLOCATION/config",
        ".g\u{200c}it/config",
        "src/.git/hooks/pre-commit",
    ] {
        for error in [
            in_project(&f.project, bad).unwrap_err(),
            open(&f.project, bad).unwrap_err(),
            read_folder(&f.project, bad).unwrap_err(),
        ] {
            assert_eq!(error.code, ErrorCode::NotAllowed, "{bad:?}");
        }
    }
    assert_eq!(names(&read_folder(&f.project, "").unwrap()), ["src"]);
    // Similar names are fine.
    assert_eq!(
        text_of(content(&f, ".gitignore", b"x")).as_deref(),
        Some("x")
    );
}

#[test]
fn lists_links_but_never_follows_them() {
    let f = fixture();
    link_dir(&f.base.join("outside"), &f.project.join("out"));
    // This one stays in the project, but hides where it leads.
    link_dir(&f.project.join(".git"), &f.project.join("innocent"));

    let listing = read_folder(&f.project, "").unwrap();
    assert_eq!(names(&listing), ["src", "innocent", "out"]);
    assert_eq!(listing.entries[1].kind, EntryKind::Link);
    assert_eq!(listing.entries[2].kind, EntryKind::Link);

    for path in ["out", "out/secret.txt", "innocent", "innocent/config"] {
        assert_eq!(
            open(&f.project, path).unwrap_err().code,
            ErrorCode::NotAllowed,
            "{path}"
        );
        assert_eq!(
            read_folder(&f.project, path).unwrap_err().code,
            ErrorCode::NotAllowed,
            "{path}"
        );
    }
}

#[cfg(unix)]
#[test]
fn never_follows_file_links_or_reads_pipes() {
    let f = fixture();
    let link = f.project.join("link.txt");
    std::os::unix::fs::symlink(f.base.join("outside").join("secret.txt"), link).unwrap();
    assert_eq!(
        open(&f.project, "link.txt").unwrap_err().code,
        ErrorCode::NotAllowed
    );

    let pipe = f.project.join("pipe");
    let made = std::process::Command::new("mkfifo").arg(&pipe).status();
    assert!(made.unwrap().success());
    assert_eq!(
        open(&f.project, "pipe").unwrap_err().code,
        ErrorCode::InvalidInput
    );
    assert!(!names(&read_folder(&f.project, "").unwrap()).contains(&"pipe"));
}

#[test]
fn sorts_folders_first_and_limits_the_list() {
    let f = fixture();
    let many = f.project.join("many");
    fs::create_dir_all(many.join("Zfolder")).unwrap();
    for index in 0..MAX_ENTRIES + 5 {
        fs::write(many.join(format!("f{index:05}")), "").unwrap();
    }
    let listing = read_folder(&f.project, "many").unwrap();
    assert_eq!(listing.total, MAX_ENTRIES + 6);
    assert_eq!(listing.entries.len(), MAX_ENTRIES);
    assert_eq!(names(&listing)[..2], ["Zfolder", "f00000"]);
}

#[test]
fn reports_missing_paths_files_and_folders() {
    let f = fixture();
    let code = |result: AppResult<Listing>| result.unwrap_err().code;
    assert_eq!(code(read_folder(&f.project, "gone")), ErrorCode::NotFound);
    assert!(read_folder(&f.project, "src/a.txt").is_err());
    assert_eq!(
        open(&f.project, "gone.txt").unwrap_err().code,
        ErrorCode::NotFound
    );
    assert_eq!(open(&f.project, "src").unwrap().content, Content::Folder);
}

#[test]
fn opens_text_and_recognizes_everything_else() {
    let f = fixture();
    let read = |name: &str, bytes: &[u8]| text_of(content(&f, name, bytes));
    assert_eq!(
        read("bom.txt", b"\xEF\xBB\xBFhi\r\n").as_deref(),
        Some("hi\r\n")
    );
    assert_eq!(read("empty", b"").as_deref(), Some(""));
    assert_eq!(content(&f, "zero.txt", b"a\0b"), Content::Binary);
    assert_eq!(content(&f, "latin1.txt", b"caf\xE9"), Content::Binary);
    assert_eq!(content(&f, "utf16.txt", b"\xFF\xFEa\0"), Content::Binary);

    let limit = usize::try_from(MAX_TEXT_BYTES).unwrap();
    let full = "a".repeat(limit);
    assert_eq!(read("full.txt", full.as_bytes()), Some(full));
    let long = vec![b'a'; limit + 1];
    assert_eq!(content(&f, "long.txt", &long), Content::TooLarge);
    assert_eq!(content(&f, "fake.png", &long), Content::TooLarge);

    let opened = open(&f.project, "src/a.txt").unwrap();
    assert_eq!(opened.size_bytes, 5);
    assert!(opened.modified_ms.is_some());
}

#[test]
fn recognizes_images_by_their_content() {
    let f = fixture();
    let mime = |name: &str, bytes: &[u8]| match content(&f, name, bytes) {
        Content::Image { mime, data } => {
            let decoded = base64::engine::general_purpose::STANDARD.decode(data);
            assert_eq!(decoded.unwrap(), bytes);
            Some(mime)
        }
        _ => None,
    };
    assert_eq!(mime("a.png", b"\x89PNG\r\n\x1a\nx"), Some("image/png"));
    assert_eq!(mime("a.JPG", b"\xFF\xD8\xFFx"), Some("image/jpeg"));
    // Its real type counts, not its name.
    assert_eq!(mime("b.png", b"GIF89ax"), Some("image/gif"));
    assert_eq!(mime("a.webp", b"RIFF0000WEBPx"), Some("image/webp"));
    assert_eq!(mime("a.ico", b"\x00\x00\x01\x00x"), Some("image/x-icon"));
    assert_eq!(
        mime("a.svg", b"<?xml version=\"1.0\"?>\n<SVG></SVG>"),
        Some("image/svg+xml")
    );

    assert_eq!(mime("fake.png", b"<script>alert(1)</script>"), None);
    assert_eq!(mime("fake.svg", b"<html></html>"), None);
    assert_eq!(mime("BM.txt", b"BM is text here"), None);
    assert_eq!(mime("short.webp", b"RIFF"), None);
}
