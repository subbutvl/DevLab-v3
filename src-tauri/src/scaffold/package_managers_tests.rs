use super::super::code_tools::CodeTool;
use super::super::edits::apply;
use super::super::templates::{find, TEMPLATES};
use super::*;
use serde_json::Value;
use std::fs;

const PACKAGE: &str =
    "{\n  \"name\": \"my-app\",\n  \"scripts\": {\n    \"dev\": \"vite\"\n  }\n}\n";
const TAURI_CONFIG: &str = r#"{
  "build": {
    "beforeDevCommand": "npm run dev",
    "devUrl": "http://localhost:1420",
    "beforeBuildCommand": "npm run build",
    "frontendDist": "../dist"
  }
}
"#;
const EXPO_README: &str = "1. Install\n\n   ```bash\n   npm install\n   ```\n\n   ```bash\n   npx expo start\n   ```\n\n```bash\nnpm run reset-project\n```\n\nRun `npx expo lint`.\n";

fn project() -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    fs::create_dir(dir.path().join("src-tauri")).unwrap();
    for (file, text) in [
        ("package.json", PACKAGE),
        (TAURI, TAURI_CONFIG),
        (README, EXPO_README),
    ] {
        fs::write(dir.path().join(file), text).unwrap();
    }
    dir
}

#[test]
fn sets_the_tested_version() {
    for (manager, version) in [
        (PackageManager::Pnpm, "pnpm@11.25.0"),
        (PackageManager::Yarn, "yarn@1.22.22"),
    ] {
        for kind in [Project::Plain, Project::Tauri, Project::ExpoDefault] {
            let dir = project();
            apply(dir.path(), manager.edits(kind), &[], "my-app").unwrap();
            let text = fs::read_to_string(dir.path().join("package.json")).unwrap();
            let json: Value = serde_json::from_str(&text).unwrap();
            assert_eq!(json["packageManager"], version);
            assert_eq!(json["scripts"]["dev"], "vite");
            assert!(version.starts_with(manager.id()));
        }
    }
}

#[test]
fn tauri_runs_its_commands_with_the_same_package_manager() {
    for manager in ALL {
        let dir = project();
        apply(dir.path(), manager.edits(Project::Tauri), &[], "my-app").unwrap();
        let text = fs::read_to_string(dir.path().join(TAURI)).unwrap();
        let json: Value = serde_json::from_str(&text).unwrap();
        let id = manager.id();
        assert_eq!(json["build"]["beforeDevCommand"], format!("{id} run dev"));
        assert_eq!(
            json["build"]["beforeBuildCommand"],
            format!("{id} run build")
        );
        assert!(!text.contains("\"npm "));
    }
}

#[test]
fn the_readme_of_expo_has_no_other_commands() {
    for manager in ALL {
        let dir = project();
        let edits = manager.edits(Project::ExpoDefault);
        apply(dir.path(), edits, &[], "my-app").unwrap();
        let text = fs::read_to_string(dir.path().join(README)).unwrap();
        // "pnpm" also contains "npm".
        let words: Vec<_> = text.split([' ', '\n', '`']).collect();
        assert!(!words.contains(&"npm") && !words.contains(&"npx"), "{text}");
        for command in ["install", "expo start", "run reset-project", "expo lint"] {
            assert!(text.contains(&format!("{} {command}", manager.id())));
        }
    }
}

#[test]
fn only_works_with_the_tested_projects() {
    let with: Vec<_> = TEMPLATES
        .iter()
        .filter(|template| template.package_managers().is_some())
        .map(|template| template.id)
        .collect();
    assert_eq!(
        with,
        ["react", "nextjs", "tauri-react", "expo", "expo-blank"]
    );
    for (id, style) in [("vue", Some("none")), ("dotnet-console", None)] {
        for manager in ALL {
            let choice = find(id, style).unwrap();
            assert!(choice.with_manager(Some(manager)).is_err(), "{id}");
        }
        assert!(find(id, style).unwrap().with_manager(None).is_ok());
    }
}

/// DevLab never starts pnpm or Yarn, and no tool is asked to.
#[test]
fn the_package_manager_never_changes_what_runs() {
    for (id, style) in [
        ("react", Some("tailwind")),
        ("nextjs", Some("none")),
        ("tauri-react", None),
        ("expo", None),
    ] {
        let npm = find(id, style).unwrap();
        for manager in ALL {
            let other = find(id, style).unwrap();
            let other = other.with_manager(Some(manager)).unwrap();
            assert_eq!(npm.args("my-app"), other.args("my-app"), "{id}");
            assert!(other.changed_files().contains(&"package.json"), "{id}");
            let config = other.changed_files().contains(&TAURI);
            assert_eq!(config, id == "tauri-react");
            assert_eq!(
                other.changed_files().contains(&README),
                id == "expo",
                "{id}"
            );
        }
    }
}

/// Prettier would format `pnpm-lock.yaml`, but not `yarn.lock`. Only the package manager
/// should change its lockfile.
#[test]
fn prettier_leaves_the_lockfile_alone() {
    for id in ["react", "nextjs"] {
        for (manager, ignored) in [
            (None, "package-lock.json\n"),
            (Some(PackageManager::Pnpm), "pnpm-lock.yaml\n"),
            (Some(PackageManager::Yarn), "package-lock.json\n"),
        ] {
            let choice = find(id, Some("none")).unwrap();
            let choice = choice.with_tools(vec![CodeTool::Prettier]).unwrap();
            let choice = choice.with_manager(manager).unwrap();
            let files = choice.new_files();
            let names: Vec<_> = files.iter().map(|new| new.file).collect();
            assert_eq!(names, [".prettierignore", ".prettierrc"], "{manager:?}");
            assert_eq!(files[0].text, ignored, "{id} {manager:?}");
        }
    }
}

/// Tauri's also leaves out its build output, with every package manager (M32).
#[test]
fn prettier_leaves_tauri_s_build_output_alone() {
    for (manager, lockfile) in [
        (None, "package-lock.json"),
        (Some(PackageManager::Pnpm), "pnpm-lock.yaml"),
        (Some(PackageManager::Yarn), "package-lock.json"),
    ] {
        let choice = find("tauri-react", None).unwrap();
        let choice = choice.with_tools(vec![CodeTool::Prettier]).unwrap();
        let choice = choice.with_manager(manager).unwrap();
        let ignore = choice.new_files()[0];
        assert_eq!(ignore.file, ".prettierignore");
        let wanted = format!("{lockfile}\nsrc-tauri/target\nsrc-tauri/gen\n");
        assert_eq!(ignore.text, wanted, "{manager:?}");
    }
}
