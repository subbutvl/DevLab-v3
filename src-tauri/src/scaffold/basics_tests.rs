use super::*;
use Basic::{Editorconfig, Gitignore, License as LicenseFile, Readme};

const ALL: &[Basic] = &[Readme, Gitignore, Editorconfig, LicenseFile];

fn mit(holder: &str) -> Option<License> {
    Some(License::Mit {
        holder: holder.to_string(),
        year: 2026,
    })
}

fn everything() -> Basics {
    Basics {
        readme: Some(" An app ".to_string()),
        gitignore: true,
        editorconfig: true,
        license: mit(" Example & Co "),
    }
}

#[test]
fn writes_what_was_chosen() {
    let dir = tempfile::tempdir().unwrap();
    let basics = everything();
    basics.check(ALL).unwrap();
    let kept = basics.write(dir.path(), "my-app", "bin/\n").unwrap();
    assert!(kept.is_empty());
    let read = |name: &str| fs::read_to_string(dir.path().join(name)).unwrap();
    assert_eq!(read("README.md"), "# my-app\n\nAn app\n");
    assert_eq!(read(".gitignore"), "bin/\n");
    assert!(read(".editorconfig").contains("root = true"));
    let license = read("LICENSE");
    assert!(license.starts_with("MIT License\n\nCopyright (c) 2026 Example & Co\n\nPermission is"));
    assert!(license.ends_with("SOFTWARE.\n"));
}

#[test]
fn nothing_chosen_writes_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let basics = Basics::default();
    basics.check(&[]).unwrap();
    assert!(basics.write(dir.path(), "a", "").unwrap().is_empty());
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
}

#[test]
fn an_empty_description_and_the_apache_license_are_fine() {
    let dir = tempfile::tempdir().unwrap();
    let basics = Basics {
        readme: Some(String::new()),
        license: Some(License::Apache),
        ..Basics::default()
    };
    basics.check(ALL).unwrap();
    basics.write(dir.path(), "my-app", "").unwrap();
    let read = |name: &str| fs::read_to_string(dir.path().join(name)).unwrap();
    assert_eq!(read("README.md"), "# my-app\n");
    // The official text, unchanged.
    assert_eq!(read("LICENSE"), APACHE);
    assert_eq!(APACHE.len(), 11_358);
    assert!(APACHE.contains("Version 2.0, January 2004") && !APACHE.contains('\r'));
}

#[test]
fn never_replaces_or_doubles_a_file_from_the_tool() {
    for (existing, left) in [
        ("README.md", "README.md"),
        ("readme.MD", "README.md"),
        ("Readme.txt", "README.md"),
        (".GitIgnore", ".gitignore"),
        (".editorconfig", ".editorconfig"),
        ("license.txt", "LICENSE"),
        ("LICENCE", "LICENSE"),
        ("COPYING", "LICENSE"),
    ] {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join(existing), "keep").unwrap();
        let kept = everything().write(dir.path(), "my-app", "").unwrap();
        assert_eq!(kept, [left], "{existing}");
        let text = fs::read_to_string(dir.path().join(existing)).unwrap();
        assert_eq!(text, "keep", "{existing}");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 4, "{existing}");
    }
    // A folder counts too.
    let dir = tempfile::tempdir().unwrap();
    fs::create_dir(dir.path().join("LICENSE")).unwrap();
    let kept = everything().write(dir.path(), "my-app", "").unwrap();
    assert_eq!(kept, ["LICENSE"]);
}

#[test]
fn only_adds_what_the_template_has() {
    for (available, missing) in [
        (&[][..], "README.md"),
        (&[Readme][..], ".gitignore"),
        (&[Readme, Gitignore, Editorconfig][..], "LICENSE"),
    ] {
        let error = everything().check(available).unwrap_err();
        assert_eq!(error.detail.as_deref(), Some(missing));
    }
}

#[test]
fn refuses_text_that_could_change_the_files() {
    for holder in [
        "",
        "  ",
        "a\nb",
        "a\rb",
        "a\0",
        "a\u{202e}b",
        &"a".repeat(101),
    ] {
        let basics = Basics {
            license: mit(holder),
            ..Basics::default()
        };
        assert!(basics.check(ALL).is_err(), "{holder:?}");
    }
    for description in ["a\nb", "a\u{200b}", &"a".repeat(501)] {
        let basics = Basics {
            readme: Some(description.to_string()),
            ..Basics::default()
        };
        assert!(basics.check(ALL).is_err(), "{description:?}");
    }
    for year in [0, 1969, 10_000] {
        let license = Some(License::Mit {
            holder: "a".to_string(),
            year,
        });
        let basics = Basics {
            license,
            ..Basics::default()
        };
        assert!(basics.check(ALL).is_err(), "{year}");
    }
}

#[test]
fn the_webview_can_only_choose() {
    let read = |json: &str| serde_json::from_str::<Basics>(json);
    let basics = read(
        r#"{"readme":"Hi","gitignore":true,"editorconfig":false,
            "license":{"kind":"mit","holder":"Me","year":2026},"path":"../x","text":"evil"}"#,
    )
    .unwrap();
    assert_eq!(basics.chosen(), [Readme, Gitignore, LicenseFile]);
    let apache =
        r#"{"readme":null,"gitignore":false,"editorconfig":false,"license":{"kind":"apache"}}"#;
    assert_eq!(read(apache).unwrap().license, Some(License::Apache));
    assert!(read(&apache.replace("apache", "evil")).is_err());
    assert!(read(&apache.replace("apache", "mit")).is_err());
}
