use super::*;
use serde_json::Value;

const ALL: [&Package; 7] = [
    &CREATE_VITE,
    &CREATE_ELECTRON,
    &CREATE_NEXT_APP,
    &ANGULAR_CLI,
    &CREATE_TAURI_APP,
    &EXPO_DEFAULT,
    &EXPO_BLANK,
];
const TEMPLATES: [&Package; 2] = [&EXPO_DEFAULT, &EXPO_BLANK];

#[test]
fn every_package_has_an_exact_version_and_a_checksum() {
    for tool in ALL {
        let json: Value = serde_json::from_str(tool.package_json).unwrap();
        let lock: Value = serde_json::from_str(tool.lockfile).unwrap();
        let wanted = serde_json::json!({ tool.name: tool.version });
        assert_eq!(json["dependencies"], wanted, "{}", tool.name);
        assert!(json.get("scripts").is_none());
        assert_eq!(lock["lockfileVersion"], 3);

        let packages = lock["packages"].as_object().unwrap();
        assert_eq!(packages[""]["dependencies"], wanted, "{}", tool.name);
        let installed = &packages[&format!("node_modules/{}", tool.name)];
        assert_eq!(installed["version"], tool.version, "{}", tool.name);
        for (path, package) in packages.iter().filter(|(path, _)| !path.is_empty()) {
            let text = |key: &str| package[key].as_str().unwrap_or_default();
            assert!(text("integrity").starts_with("sha512-"), "{path}");
            assert!(
                text("resolved").starts_with("https://registry.npmjs.org/"),
                "{path}"
            );
            assert!(package.get("hasInstallScript").is_none(), "{path}");
            assert!(package.get("link").is_none(), "{path}");
        }
        assert_eq!(tool.package_count(), packages.len() - 1, "{}", tool.name);
    }
}

#[test]
fn a_template_is_its_only_package_and_never_runs() {
    for package in ALL {
        let is_template = TEMPLATES.iter().any(|other| other.name == package.name);
        assert_eq!(package.runs(), !is_template, "{}", package.name);
        assert_eq!(package.script(Path::new("base")).is_none(), is_template);
    }
    for package in TEMPLATES {
        assert_eq!(package.package_count(), 1, "{}", package.name);
        let lock: Value = serde_json::from_str(package.lockfile).unwrap();
        let installed = &lock["packages"][&format!("node_modules/{}", package.name)];
        for key in [
            "dependencies",
            "optionalDependencies",
            "peerDependencies",
            "bin",
        ] {
            assert!(installed.get(key).is_none(), "{} {key}", package.name);
        }
    }
}

/// Like after `npm ci`.
fn install(package: &Package, base: &Path) -> PathBuf {
    package.prepare(base).unwrap();
    let installed = package.installed(base);
    fs::create_dir_all(&installed).unwrap();
    fs::write(installed.join(PACKAGE_JSON), "{}").unwrap();
    let modules = installed.parent().unwrap();
    fs::write(modules.join(HIDDEN_LOCKFILE), "{}").unwrap();
    installed
}

#[test]
fn a_template_is_only_used_if_nothing_else_was_installed() {
    let dir = tempfile::tempdir().unwrap();
    let base = dunce::canonicalize(dir.path()).unwrap();
    // Nothing was installed at all.
    EXPO_DEFAULT.prepare(&base).unwrap();
    assert!(EXPO_DEFAULT.check_template(&base).is_err());
    let installed = install(&EXPO_DEFAULT, &base);
    assert_eq!(EXPO_DEFAULT.check_template(&base).unwrap(), installed);

    let modules = installed.parent().unwrap();
    for extra in [
        modules.join("react-native"),
        modules.join(".bin"),
        modules.join("@expo"),
        installed.join(MODULES),
    ] {
        fs::create_dir(&extra).unwrap();
        let error = EXPO_DEFAULT.check_template(&base).unwrap_err();
        assert_eq!(error.code, ErrorCode::LaunchFailed);
        assert_eq!(error.detail, Some(extra.display().to_string()));
        fs::remove_dir(&extra).unwrap();
    }
    assert!(EXPO_DEFAULT.check_template(&base).is_ok());
}

#[test]
fn a_template_is_never_a_link() {
    let dir = tempfile::tempdir().unwrap();
    let top = dunce::canonicalize(dir.path()).unwrap();
    let (base, outside) = (top.join("base"), top.join("outside"));
    let installed = install(&EXPO_BLANK, &base);
    fs::rename(&installed, &outside).unwrap();
    link_dir(&outside, &installed);
    assert!(EXPO_BLANK.check_template(&base).is_err());
}

#[test]
fn installs_without_scripts_or_settings_from_above() {
    let args = CREATE_VITE.install_args(Path::new("npm-cli.js"));
    assert_eq!(args[..2], ["npm-cli.js", "ci"]);
    for needed in [
        "--ignore-scripts",
        "--no-workspaces",
        "--no-global",
        "--include=optional",
    ] {
        assert!(args.iter().any(|arg| arg == needed), "{needed}");
    }
}

#[test]
fn checks_the_version_of_node() {
    for (tool, good, bad) in [
        (
            &CREATE_VITE,
            &["20.19.0", "20.20.1", "22.12.0", "23.0.0", "26.7.0"][..],
            &["18.20.0", "20.18.9", "21.9.0", "22.11.9", "", "x"][..],
        ),
        (
            &ANGULAR_CLI,
            &["22.22.3", "24.15.0", "26.0.0", "27.1.0"],
            &[
                "22.22.2",
                "23.9.0",
                "24.14.9",
                "25.9.0",
                "26.0.0-nightly1",
                "27.0.0-rc.1",
            ],
        ),
        (
            &EXPO_DEFAULT,
            &["22.13.0", "24.3.0", "26.7.0", "27.0.0"],
            &["20.19.0", "22.12.9", "23.9.0", "24.2.9", "25.9.0"],
        ),
    ] {
        for version in good {
            assert!(tool.check_node(version).is_ok(), "{} {version}", tool.name);
        }
        for version in bad {
            assert!(tool.check_node(version).is_err(), "{} {version}", tool.name);
        }
    }
}

#[test]
fn prepares_its_folder_again_and_again() {
    let dir = tempfile::tempdir().unwrap();
    let base = dunce::canonicalize(dir.path()).unwrap();
    ANGULAR_CLI.prepare(&base).unwrap();
    let folder = ANGULAR_CLI.dir(&base);
    assert!(ANGULAR_CLI.check_installed(&base).is_err());

    let script = ANGULAR_CLI.script(&base).unwrap();
    assert!(script.ends_with("angular-cli/node_modules/@angular/cli/bin/ng.js"));
    fs::create_dir_all(script.parent().unwrap()).unwrap();
    fs::write(&script, "").unwrap();
    fs::write(folder.join(LOCKFILE), "changed").unwrap();
    ANGULAR_CLI.prepare(&base).unwrap();
    let lockfile = fs::read_to_string(folder.join(LOCKFILE)).unwrap();
    assert_eq!(lockfile, ANGULAR_CLI.lockfile);
    assert_eq!(ANGULAR_CLI.check_installed(&base).unwrap(), script);
}

#[test]
fn never_writes_through_a_hard_link() {
    let dir = tempfile::tempdir().unwrap();
    let base = dunce::canonicalize(dir.path()).unwrap();
    CREATE_VITE.prepare(&base).unwrap();
    let (other, file) = (
        base.join("other.json"),
        CREATE_VITE.dir(&base).join(PACKAGE_JSON),
    );
    fs::write(&other, "keep").unwrap();
    fs::remove_file(&file).unwrap();
    fs::hard_link(&other, &file).unwrap();
    CREATE_VITE.prepare(&base).unwrap();
    assert_eq!(fs::read_to_string(&other).unwrap(), "keep");
}

#[test]
fn refuses_a_changed_folder() {
    for name in [".npmrc", "npm-shrinkwrap.json", "other"] {
        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        CREATE_VITE.prepare(&base).unwrap();
        fs::write(CREATE_VITE.dir(&base).join(name), "").unwrap();
        let error = CREATE_VITE.prepare(&base).unwrap_err();
        assert!(error.detail.unwrap().ends_with(name), "{name}");
    }
}

#[test]
fn refuses_links() {
    for linked in ["npm-tools/create-vite", "npm-home", "node_modules"] {
        let dir = tempfile::tempdir().unwrap();
        let top = dunce::canonicalize(dir.path()).unwrap();
        let (base, outside) = (top.join("base"), top.join("outside"));
        fs::create_dir_all(base.join("npm-tools")).unwrap();
        fs::create_dir(&outside).unwrap();
        let link = if linked == "node_modules" {
            CREATE_VITE.prepare(&base).unwrap();
            CREATE_VITE.dir(&base).join(linked)
        } else {
            base.join(linked)
        };
        link_dir(&outside, &link);
        assert!(CREATE_VITE.prepare(&base).is_err(), "{linked}");
        assert_eq!(fs::read_dir(&outside).unwrap().count(), 0, "{linked}");
    }
}

pub fn link_dir(target: &Path, link: &Path) {
    #[cfg(unix)]
    std::os::unix::fs::symlink(target, link).unwrap();
    #[cfg(windows)]
    {
        // To cmd, a slash starts an option.
        let plain = |path: &Path| path.display().to_string().replace('/', "\\");
        assert!(std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(plain(link))
            .arg(plain(target))
            .stdout(std::process::Stdio::null())
            .status()
            .unwrap()
            .success());
    }
}
