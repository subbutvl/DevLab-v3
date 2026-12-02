use super::*;

const EDITS: &[Edit] = &[
    edit("a.txt", "one\n", "one\n1\n"),
    edit("a.txt", "two", "2"),
    edit("src/b.txt", "start", "new start"),
];

fn project(a: &str, b: &str) -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    fs::create_dir(dir.path().join("src")).unwrap();
    fs::write(dir.path().join("a.txt"), a).unwrap();
    fs::write(dir.path().join("src/b.txt"), b).unwrap();
    dir
}

#[test]
fn applies_every_edit() {
    let dir = project("one\r\ntwo\r\n", "start");
    apply(dir.path(), EDITS, &[], "my-app").unwrap();
    let read = |name| fs::read_to_string(dir.path().join(name)).unwrap();
    assert_eq!(read("a.txt"), "one\n1\n2\n");
    assert_eq!(read("src/b.txt"), "new start");
}

#[test]
fn writes_nothing_if_one_edit_does_not_match_exactly_once() {
    for (a, b) in [
        ("one\ntwo", "other"),
        ("one\ntwo", "start start"),
        ("one\n", "start"),
        ("one\ntwo two", "start"),
    ] {
        let dir = project(a, b);
        let error = apply(dir.path(), EDITS, &[], "my-app").unwrap_err();
        assert_eq!(error.code, ErrorCode::LaunchFailed);
        let read = |name| fs::read_to_string(dir.path().join(name)).unwrap();
        assert_eq!((read("a.txt").as_str(), read("src/b.txt").as_str()), (a, b));
    }
}

#[test]
fn refuses_files_that_are_missing_or_unusual() {
    let dir = project("one\ntwo", "start");
    fs::remove_file(dir.path().join("src/b.txt")).unwrap();
    assert!(apply(dir.path(), EDITS, &[], "my-app").is_err());
    fs::create_dir(dir.path().join("src/b.txt")).unwrap();
    assert!(apply(dir.path(), EDITS, &[], "my-app").is_err());

    let large = format!("start{}", "x".repeat(MAX_FILE as usize));
    assert!(apply(project("one\ntwo", &large).path(), EDITS, &[], "my-app").is_err());
    let dir = project("one\ntwo", "");
    fs::write(dir.path().join("src/b.txt"), b"start \xff").unwrap();
    assert!(apply(dir.path(), EDITS, &[], "my-app").is_err());
}

#[test]
fn adds_the_name_and_the_scheme() {
    let edits = [edit("a.txt", "one", "{name} {scheme} {other}")];
    let dir = project("one", "");
    apply(dir.path(), &edits, &[], "my-2nd-app").unwrap();
    let text = fs::read_to_string(dir.path().join("a.txt")).unwrap();
    assert_eq!(text, "my-2nd-app my2ndapp {other}");
}

#[test]
fn new_files_are_added_with_the_edits() {
    let dir = project("one\ntwo", "start");
    let new = NewFile {
        file: "new.json",
        text: "{}\n",
    };
    apply(dir.path(), EDITS, &[&new], "my-app").unwrap();
    let read = |name| fs::read_to_string(dir.path().join(name)).unwrap();
    assert_eq!(read("new.json"), "{}\n");
    assert_eq!(read("src/b.txt"), "new start");
}

#[test]
fn a_new_file_never_replaces_one_and_nothing_is_written_then() {
    let new = |file| NewFile { file, text: "new" };
    // A file, a folder, and one of the edited files.
    for taken in ["taken.txt", "src", "a.txt"] {
        let dir = project("one\ntwo", "start");
        fs::write(dir.path().join("taken.txt"), "keep").unwrap();
        let (first, second) = (new("first.txt"), new(taken));
        let error = apply(dir.path(), EDITS, &[&first, &second], "my-app").unwrap_err();
        assert_eq!(error.code, ErrorCode::Conflict);
        assert_eq!(error.detail.as_deref(), Some(taken));
        let read = |name| fs::read_to_string(dir.path().join(name)).unwrap();
        assert_eq!(read("taken.txt"), "keep");
        assert_eq!(read("a.txt"), "one\ntwo");
        assert_eq!(read("src/b.txt"), "start");
        assert!(!dir.path().join("first.txt").exists(), "{taken}");
    }

    // An edit that doesn't match: no new file either.
    let dir = project("one\ntwo", "other");
    assert!(apply(dir.path(), EDITS, &[&new("first.txt")], "my-app").is_err());
    assert!(!dir.path().join("first.txt").exists());
}

#[test]
fn new_files_can_be_in_new_folders() {
    let dir = project("one\ntwo", "start");
    let utils = NewFile {
        file: "src/lib/utils.ts",
        text: "utils",
    };
    let deep = NewFile {
        file: "a/b/c.txt",
        text: "deep",
    };
    apply(dir.path(), EDITS, &[&utils, &deep], "my-app").unwrap();
    let read = |name| fs::read_to_string(dir.path().join(name)).unwrap();
    assert_eq!(read("src/lib/utils.ts"), "utils");
    assert_eq!(read("a/b/c.txt"), "deep");
    assert_eq!(read("src/b.txt"), "new start");

    // A file where a folder would have to be.
    let dir = project("one\ntwo", "start");
    let inside = NewFile {
        file: "a.txt/new.txt",
        text: "new",
    };
    let error = apply(dir.path(), EDITS, &[&inside], "my-app").unwrap_err();
    assert_eq!(error.code, ErrorCode::Conflict);
    assert_eq!(
        fs::read_to_string(dir.path().join("a.txt")).unwrap(),
        "one\ntwo"
    );
}

#[test]
fn new_files_stay_in_the_project() {
    let dir = tempfile::tempdir().unwrap();
    let project = dir.path().join("project");
    fs::create_dir_all(project.join("src")).unwrap();
    fs::write(project.join("a.txt"), "one\ntwo").unwrap();
    fs::write(project.join("src/b.txt"), "start").unwrap();
    let outside = dir.path().join("outside.txt").display().to_string();
    for file in [
        "../outside.txt",
        "src/../../outside.txt",
        "./a/new.txt",
        outside.as_str(),
    ] {
        // Only for the test: the real ones are constants.
        let file: &'static str = Box::leak(file.to_string().into_boxed_str());
        let new = NewFile { file, text: "new" };
        let error = apply(&project, EDITS, &[&new], "my-app").unwrap_err();
        assert_eq!(error.code, ErrorCode::InvalidInput, "{file}");
        assert!(!dir.path().join("outside.txt").exists(), "{file}");
        assert!(!project.join("a").exists(), "{file}");
        assert_eq!(
            fs::read_to_string(project.join("a.txt")).unwrap(),
            "one\ntwo"
        );
    }
}
