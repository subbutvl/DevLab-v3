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
    apply(dir.path(), EDITS).unwrap();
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
        let error = apply(dir.path(), EDITS).unwrap_err();
        assert_eq!(error.code, ErrorCode::LaunchFailed);
        let read = |name| fs::read_to_string(dir.path().join(name)).unwrap();
        assert_eq!((read("a.txt").as_str(), read("src/b.txt").as_str()), (a, b));
    }
}

#[test]
fn refuses_files_that_are_missing_or_unusual() {
    let dir = project("one\ntwo", "start");
    fs::remove_file(dir.path().join("src/b.txt")).unwrap();
    assert!(apply(dir.path(), EDITS).is_err());
    fs::create_dir(dir.path().join("src/b.txt")).unwrap();
    assert!(apply(dir.path(), EDITS).is_err());

    let large = format!("start{}", "x".repeat(MAX_FILE as usize));
    assert!(apply(project("one\ntwo", &large).path(), EDITS).is_err());
    let dir = project("one\ntwo", "");
    fs::write(dir.path().join("src/b.txt"), b"start \xff").unwrap();
    assert!(apply(dir.path(), EDITS).is_err());
}

#[test]
fn package_json_stays_valid() {
    let package = r#"{
  "name": "my-app",
  "scripts": {
    "dev": "next dev"
  },
  "dependencies": {
    "next": "16.4.6",
    "react": "^19.3.1",
    "rxjs": "~7.8.0",
    "vue": "^3.5.44"
  },
  "devDependencies": {
    "@types/node": "^24.19.2",
    "typescript": "~6.0.3"
  }
}
"#;
    for edits in [
        TAILWIND_REACT,
        TAILWIND_VUE,
        TAILWIND_SVELTE,
        BOOTSTRAP_REACT,
        BOOTSTRAP_VUE,
        BOOTSTRAP_NEXT,
        BOOTSTRAP_ANGULAR,
    ] {
        let dir = project("", "");
        fs::write(dir.path().join(PACKAGE), package).unwrap();
        for edit in edits.iter().filter(|edit| edit.file == PACKAGE) {
            apply(dir.path(), std::slice::from_ref(edit)).unwrap();
        }
        let text = fs::read_to_string(dir.path().join(PACKAGE)).unwrap();
        let json: serde_json::Value = serde_json::from_str(&text).unwrap();
        let added = [
            &json["dependencies"]["bootstrap"],
            &json["devDependencies"]["tailwindcss"],
        ];
        assert!(added.iter().any(|version| version.is_string()), "{text}");
    }
}
