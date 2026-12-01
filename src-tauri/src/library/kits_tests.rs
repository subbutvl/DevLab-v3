use super::*;
use crate::git::tests::Repo;
use std::path::PathBuf;
use tauri::async_runtime::block_on;

fn library() -> (tempfile::TempDir, PathBuf, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let base = dunce::canonicalize(dir.path()).unwrap();
    let (folder, outside) = (base.join("library"), base.join("outside"));
    fs::create_dir(&folder).unwrap();
    fs::create_dir(&outside).unwrap();
    (dir, folder, outside)
}

fn slugs(folder: &Path) -> Vec<String> {
    let found = read(folder).unwrap();
    found.kits.into_iter().map(|kit| kit.slug).collect()
}

#[test]
fn creates_lists_and_saves_kits() {
    let (_dir, folder, _) = library();
    assert_eq!(read(&folder).unwrap(), Kits::default());
    let first = save(&folder, "react", "{\"a\":1}\n", None).unwrap();
    let again = save(&folder, "react", "{}", None).unwrap_err();
    assert_eq!(again.code, ErrorCode::Conflict);

    let second = save(&folder, "react", "{\"a\":2}\n", Some(&first.version)).unwrap();
    let stale = save(&folder, "react", "{}", Some(&first.version)).unwrap_err();
    assert_eq!(stale.code, ErrorCode::Conflict);
    let kit = &read(&folder).unwrap().kits[0];
    assert_eq!(kit.json.as_deref(), Some("{\"a\":2}\n"));
    assert_eq!(kit.version.as_deref(), Some(second.version.as_str()));
}

#[test]
fn refuses_bad_names_and_contents() {
    let (_dir, folder, _) = library();
    for slug in ["", "..", "../x", "a/b", "A", "con", ".git", "a.json", "-a"] {
        assert!(save(&folder, slug, "{}", None).is_err(), "{slug:?}");
        assert!(trash(&folder, slug).is_err(), "{slug:?}");
    }
    for json in ["", "[]", "text", "{}\r\n"] {
        assert!(save(&folder, "kit", json, None).is_err(), "{json:?}");
    }
    let long = format!("{{\"a\":\"{}\"}}", "x".repeat(70 * 1024));
    assert!(save(&folder, "kit", &long, None).is_err());
    assert!(!folder.join(FOLDER).exists());
}

#[test]
fn lists_only_files_that_can_be_kits() {
    let (_dir, folder, _) = library();
    let kits = folder.join(FOLDER);
    fs::create_dir_all(kits.join("folder.json")).unwrap();
    for name in ["good.json", "Bad Name.json", "note.md", "con.json"] {
        // Windows doesn't allow "con.json".
        let _ = fs::write(kits.join(name), "{}");
    }
    fs::write(kits.join("binary.json"), [0, 1, 2]).unwrap();
    assert_eq!(slugs(&folder), ["binary", "good"]);
    assert_eq!(read(&folder).unwrap().kits[0].json, None);
}

#[test]
fn never_follows_links() {
    let (_dir, folder, outside) = library();
    fs::write(outside.join("secret.json"), "{}").unwrap();
    let link = folder.join(FOLDER);
    #[cfg(unix)]
    std::os::unix::fs::symlink(&outside, &link).unwrap();
    #[cfg(windows)]
    assert!(std::process::Command::new("cmd")
        .args(["/C", "mklink", "/J"])
        .arg(&link)
        .arg(&outside)
        .stdout(std::process::Stdio::null())
        .status()
        .unwrap()
        .success());
    assert!(slugs(&folder).is_empty());
    let version = file_edits::version_of(b"{}");
    for result in [
        save(&folder, "new", "{}", None).map(|_| ()),
        save(&folder, "secret", "{\"a\":1}", Some(&version)).map(|_| ()),
        trash(&folder, "secret"),
    ] {
        assert_eq!(result.unwrap_err().code, ErrorCode::NotAllowed);
    }
    assert!(!outside.join("new.json").exists());
    assert_eq!(
        fs::read_to_string(outside.join("secret.json")).unwrap(),
        "{}"
    );
}

#[test]
fn finds_the_last_commit_only_for_unchanged_files() {
    let repo = Repo::new();
    let path = |name: &str| format!("items/rules/{name}/CLAUDE.md");
    let paths = ["first", "changed", "new", "missing"].map(path);
    let sources = || block_on(sources(&repo.path, &paths)).unwrap();
    assert_eq!(sources(), [None, None, None, None]);

    repo.write(&paths[0], "one\n");
    repo.write(&paths[1], "two\n");
    repo.commit("both");
    let both = sources();
    assert_eq!(both[0].as_ref().map(String::len), Some(40));
    assert_eq!(both[0], both[1]);

    repo.write("other.txt", "x\n");
    repo.commit("another file");
    repo.write(&paths[1], "changed\n");
    repo.write(&paths[2], "new\n");
    let now = sources();
    assert_eq!(now, [both[0].clone(), None, None, None]);

    for bad in ["library.json", "items/rules/x/../../../.git/config", ""] {
        assert!(block_on(super::sources(&repo.path, &[bad.to_string()])).is_err());
    }
}
