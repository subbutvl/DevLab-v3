use super::super::edits::apply;
use super::*;
use serde_json::{json, Value};

const DEFAULT_APP: &str = r#"{
  "expo": {
    "name": "HelloWorld",
    "slug": "expo-template-default",
    "version": "1.0.0",
    "scheme": "helloworld",
    "plugins": [
      "expo-router"
    ]
  }
}
"#;
const BLANK_APP: &str = r#"{
  "expo": {
    "name": "HelloWorld",
    "slug": "expo-template-blank-typescript",
    "version": "1.0.0"
  }
}
"#;
// The real ones don't end with a new line either.
const DEFAULT_PACKAGE: &str = r#"{
  "name": "expo-template-default",
  "version": "58.0.36",
  "license": "0BSD",
  "repository": {
    "type": "git",
    "url": "https://github.com/expo/expo.git",
    "directory": "templates/expo-template-default"
  },
  "main": "expo-router/entry",
  "dependencies": {
    "expo": "~58.1.0"
  },
  "scripts": {
    "web": "expo start --web",
    "lint": "expo lint"
  }
}"#;
const BLANK_PACKAGE: &str = r#"{
  "name": "expo-template-blank-typescript",
  "description": "The Blank project template includes the minimum dependencies to run and an empty root component.",
  "license": "0BSD",
  "version": "58.0.36",
  "repository": {
    "type": "git",
    "url": "https://github.com/expo/expo.git",
    "directory": "templates/expo-template-blank-typescript"
  },
  "main": "index.ts",
  "dependencies": {
    "expo": "~58.1.0"
  },
  "scripts": {
    "start": "expo start",
    "web": "expo start --web"
  }
}"#;

fn changed(app: &str, package: &str, edits: &[Edit]) -> AppResult<(String, String)> {
    let dir = tempfile::tempdir().unwrap();
    fs::write(dir.path().join(APP), app).unwrap();
    fs::write(dir.path().join(PACKAGE), package).unwrap();
    apply(dir.path(), edits, &[], "my-2nd-app")?;
    let read = |file| fs::read_to_string(dir.path().join(file)).unwrap();
    Ok((read(APP), read(PACKAGE)))
}

#[test]
fn makes_the_same_changes_as_create_expo() {
    let (app, package) = changed(DEFAULT_APP, DEFAULT_PACKAGE, DEFAULT).unwrap();
    let app: Value = serde_json::from_str(&app).unwrap();
    assert_eq!(app["expo"]["name"], "my-2nd-app");
    assert_eq!(app["expo"]["slug"], "my-2nd-app");
    // A scheme can't have every character that a name can.
    assert_eq!(app["expo"]["scheme"], "my2ndapp");
    let json: Value = serde_json::from_str(&package).unwrap();
    assert_eq!(
        json,
        json!({
            "name": "my-2nd-app",
            "version": "1.0.0",
            "main": "expo-router/entry",
            "dependencies": { "expo": "~58.1.0" },
            "scripts": { "web": "expo start --web", "lint": "expo lint" },
            "private": true
        })
    );
    assert!(package.ends_with("\"private\": true\n}\n"), "{package}");

    let (app, package) = changed(BLANK_APP, BLANK_PACKAGE, BLANK).unwrap();
    let app: Value = serde_json::from_str(&app).unwrap();
    assert_eq!(app["expo"]["name"], "my-2nd-app");
    assert_eq!(app["expo"]["slug"], "my-2nd-app");
    let json: Value = serde_json::from_str(&package).unwrap();
    assert_eq!(
        json,
        json!({
            "name": "my-2nd-app",
            "version": "1.0.0",
            "main": "index.ts",
            "dependencies": { "expo": "~58.1.0" },
            "scripts": { "start": "expo start", "web": "expo start --web" },
            "private": true
        })
    );
}

#[test]
fn another_version_of_a_template_is_refused() {
    let package = DEFAULT_PACKAGE.replace("58.0.36", "58.0.37");
    assert!(changed(DEFAULT_APP, &package, DEFAULT).is_err());
    assert!(changed(BLANK_APP, DEFAULT_PACKAGE, BLANK).is_err());
}

#[test]
fn refuses_the_same_names_as_create_expo() {
    for name in FORBIDDEN {
        assert!(check_name(name).is_err(), "{name}");
    }
    for name in ["my-app", "expo-app", "reactive", "my-expo"] {
        assert!(check_name(name).is_ok(), "{name}");
    }
}

fn template(dir: &Path) -> PathBuf {
    let source = dunce::canonicalize(dir).unwrap().join("template");
    fs::create_dir_all(source.join("_vscode")).unwrap();
    fs::create_dir_all(source.join("src/app")).unwrap();
    for file in [
        "package.json",
        "gitignore",
        "_vscode/settings.json",
        "src/app/index.tsx",
    ] {
        fs::write(source.join(file), file).unwrap();
    }
    source
}

#[test]
fn copies_every_file_with_its_final_name() {
    let dir = tempfile::tempdir().unwrap();
    let source = template(dir.path());
    let project = dir.path().join("my-app");
    copy(&source, &project).unwrap();
    for (file, text) in [
        ("package.json", "package.json"),
        (".gitignore", "gitignore"),
        (".vscode/settings.json", "_vscode/settings.json"),
        ("src/app/index.tsx", "src/app/index.tsx"),
    ] {
        assert_eq!(fs::read_to_string(project.join(file)).unwrap(), text);
    }
    assert!(!project.join("gitignore").exists());
    assert!(!project.join("_vscode").exists());
    // The package stays as it was.
    assert!(source.join("gitignore").is_file());
}

#[test]
fn never_replaces_anything() {
    let dir = tempfile::tempdir().unwrap();
    let source = template(dir.path());
    let project = dir.path().join("my-app");
    fs::create_dir(&project).unwrap();
    fs::write(project.join("package.json"), "keep").unwrap();
    assert!(copy(&source, &project).is_err());
    let text = fs::read_to_string(project.join("package.json")).unwrap();
    assert_eq!(text, "keep");
    assert!(!project.join(".gitignore").exists());

    // Both would have the same name.
    let project = dir.path().join("other");
    fs::write(source.join(".gitignore"), "first").unwrap();
    assert!(copy(&source, &project).is_err());
    // Whichever one was copied, it wasn't replaced.
    let text = fs::read_to_string(project.join(".gitignore")).unwrap();
    assert!(["first", "gitignore"].contains(&text.as_str()), "{text}");
}

#[test]
fn refuses_links_and_repositories_before_it_copies() {
    let dir = tempfile::tempdir().unwrap();
    let source = template(dir.path());
    fs::create_dir(source.join(".git")).unwrap();
    let project = dir.path().join("my-app");
    let error = copy(&source, &project).unwrap_err();
    assert_eq!(error.code, ErrorCode::LaunchFailed);
    assert!(!project.exists());
    fs::remove_dir(source.join(".git")).unwrap();

    let outside = dir.path().join("outside");
    fs::create_dir(&outside).unwrap();
    fs::write(outside.join("secret.txt"), "secret").unwrap();
    super::super::npm::tests::link_dir(&outside, &source.join("src/linked"));
    assert!(copy(&source, &project).is_err());
    assert!(!project.exists());
}
