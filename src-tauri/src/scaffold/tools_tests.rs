use super::*;
use std::fs;
use tauri::async_runtime::block_on;

struct Setup {
    _dir: tempfile::TempDir,
    base: PathBuf,
}

impl Setup {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        Self { _dir: dir, base }
    }

    fn dir(&self, name: &str) -> PathBuf {
        let dir = self.base.join(name);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// Looks like a program, but can't run.
    fn program(&self, dir: &str, name: &str) -> PathBuf {
        let path = self.dir(dir).join(file_name(name));
        fs::write(&path, b"MZ not a real program").unwrap();
        make_executable(&path);
        path
    }
}

#[cfg(unix)]
fn make_executable(path: &Path) {
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(path, fs::Permissions::from_mode(0o755)).unwrap();
}

#[cfg(windows)]
fn make_executable(_: &Path) {}

#[cfg(unix)]
fn link_dir(target: &Path, link: &Path) {
    std::os::unix::fs::symlink(target, link).unwrap();
}

#[cfg(windows)]
fn link_dir(target: &Path, link: &Path) {
    // To cmd, a slash starts an option.
    let plain = |path: &Path| path.display().to_string().replace('/', "\\");
    assert!(std::process::Command::new("cmd")
        .args(["/C", "mklink", "/J"])
        .arg(plain(link))
        .arg(plain(target))
        .stdout(Stdio::null())
        .status()
        .unwrap()
        .success());
}

#[test]
fn only_searches_absolute_folders() {
    let setup = Setup::new();
    let (first, usual) = (setup.dir("first"), setup.dir("usual"));
    let path = std::env::join_paths([
        PathBuf::from("."),
        PathBuf::new(),
        PathBuf::from("relative"),
        first.clone(),
    ])
    .unwrap();
    let dirs = search_dirs(Some(&path), &[PathBuf::from("bin"), usual.clone()]);
    assert_eq!(dirs, [first, usual.clone()]);
    assert_eq!(search_dirs(None, std::slice::from_ref(&usual)), [usual]);
}

#[test]
fn never_finds_scripts_or_folders() {
    let setup = Setup::new();
    let dir = setup.dir("bin");
    for name in ["node.cmd", "node.bat", "node.ps1", "node.com"] {
        fs::write(dir.join(name), "echo no").unwrap();
        make_executable(&dir.join(name));
    }
    #[cfg(windows)]
    fs::write(dir.join("node"), "#!/bin/sh\n").unwrap();
    #[cfg(unix)]
    {
        fs::write(dir.join("node"), "#!/bin/sh\necho v1.2.3\n").unwrap();
        make_executable(&dir.join("node"));
    }
    assert_eq!(find("node", std::slice::from_ref(&dir), &[]), None);

    let folder = setup.dir("folder");
    fs::create_dir(folder.join(file_name("node"))).unwrap();
    assert_eq!(find("node", &[folder], &[]), None);
}

#[cfg(unix)]
#[test]
fn needs_permission_to_run() {
    let setup = Setup::new();
    let dir = setup.dir("bin");
    fs::write(dir.join("node"), b"MZ").unwrap();
    assert_eq!(find("node", &[dir], &[]), None);
}

#[test]
fn skips_scan_roots_and_the_library_also_through_links() {
    let setup = Setup::new();
    let root = setup.dir("root");
    let inside = setup.program("root/project/bin", "node");
    let good = setup.program("good", "node");
    let link = setup.base.join("link");
    link_dir(inside.parent().unwrap(), &link);
    // A link in a scan root that leads to a good program could be changed, too.
    let back = root.join("back");
    link_dir(good.parent().unwrap(), &back);

    let dirs = [
        inside.parent().unwrap().to_path_buf(),
        link,
        root.join("project/../project/bin"),
    ];
    assert_eq!(find("node", &dirs, std::slice::from_ref(&root)), None);
    assert!(find("node", &dirs, &[]).is_some());

    let found = find(
        "node",
        &[dirs[0].clone(), good.parent().unwrap().to_path_buf()],
        std::slice::from_ref(&root),
    );
    assert_eq!(found.unwrap().real, good);
}

#[test]
fn only_accepts_plain_versions() {
    for (text, version) in [
        ("v26.7.0\r\n", "26.7.0"),
        ("10.0.100\nmore", "10.0.100"),
        ("10.0.100-rc.2.25502.107", "10.0.100-rc.2.25502.107"),
        ("  1.2.3+build  ", "1.2.3+build"),
    ] {
        assert_eq!(parse_version(text).as_deref(), Some(version), "{text:?}");
    }
    for text in [
        "",
        "\n1.2.3",
        "v",
        "1.2",
        "vv1.2.3",
        "1.2.3 <script>",
        "1.2.3\u{202e}",
        "1.2.3; rm",
        "A compatible .NET SDK was not found.",
    ] {
        assert_eq!(parse_version(text), None, "{text:?}");
    }
    assert_eq!(parse_version(&format!("1.2.{}", "3".repeat(50))), None);
}

#[test]
fn version_checks_drop_variables_that_load_code() {
    for name in [
        "NODE_OPTIONS",
        "node_options",
        "NODE_PATH",
        "npm_config_registry",
        "DOTNET_STARTUP_HOOKS",
        "DOTNET_ROOT",
        "CORECLR_ENABLE_PROFILING",
        "COMPlus_EnableDiagnostics",
        "MSBuildSDKsPath",
        "NUGET_PACKAGES",
    ] {
        assert!(is_unsafe_variable(name), "{name}");
    }
    for name in ["PATH", "HOME", "USERPROFILE", "SystemRoot", "TEMP"] {
        assert!(!is_unsafe_variable(name), "{name}");
    }

    let program = Setup::new().program("bin", "node");
    let command = version_command(&program);
    let command = command.as_std();
    assert_eq!(command.get_program(), program.as_os_str());
    assert_eq!(command.get_args().collect::<Vec<_>>(), ["--version"]);
    assert_eq!(command.get_current_dir(), program.parent());
    let set = |name: &str| {
        let found = command.get_envs().find(|(key, _)| *key == OsStr::new(name));
        found.and_then(|(_, value)| value)
    };
    assert_eq!(
        set("DOTNET_GENERATE_ASPNET_CERTIFICATE"),
        Some(OsStr::new("false"))
    );
    assert_eq!(set("DOTNET_CLI_TELEMETRY_OPTOUT"), Some(OsStr::new("1")));
}

#[test]
fn tools_run_in_their_folder_with_their_own_home() {
    let setup = Setup::new();
    let (program, dir) = (setup.program("bin", "dotnet"), setup.dir("work"));
    let home = setup.dir("home");
    let args = ["new", "console"].map(str::to_string);
    let command = dotnet_command(&program, &args, &dir, &home);
    let command = command.as_std();
    assert_eq!(command.get_program(), program.as_os_str());
    assert_eq!(command.get_args().collect::<Vec<_>>(), ["new", "console"]);
    assert_eq!(command.get_current_dir(), Some(dir.as_path()));
    let set = |name: &str| {
        let found = command.get_envs().find(|(key, _)| *key == OsStr::new(name));
        found.and_then(|(_, value)| value)
    };
    assert_eq!(set("DOTNET_CLI_HOME"), Some(home.as_os_str()));
    assert_eq!(set("DOTNET_CLI_TELEMETRY_OPTOUT"), Some(OsStr::new("1")));
}

/// Prints `text`, then waits for `seconds`. This is a shell, so it's only for tests.
fn shell(text: &str, seconds: u32) -> Command {
    #[cfg(windows)]
    let mut command = {
        let mut command = Command::new("powershell.exe");
        let script = format!("Write-Output '{text}'; Start-Sleep -Seconds {seconds}");
        command.args(["-NoProfile", "-NonInteractive", "-Command", &script]);
        command
    };
    #[cfg(unix)]
    let mut command = {
        let mut command = Command::new("/bin/sh");
        command.args(["-c", &format!("echo '{text}'; sleep {seconds}")]);
        command
    };
    command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    command
}

#[test]
fn reads_a_version_and_stops_programs_that_take_too_long() {
    let read = |command, limit| block_on(read_version(command, Duration::from_millis(limit)));
    assert_eq!(read(shell("v1.2.3", 0), 60_000).as_deref(), Some("1.2.3"));
    assert_eq!(read(shell("hello", 0), 60_000), None);
    let started = std::time::Instant::now();
    assert_eq!(read(shell("v1.2.3", 60), 1_000), None);
    assert!(started.elapsed() < Duration::from_secs(30));
}

#[test]
fn says_what_is_missing_and_what_has_no_version() {
    let setup = Setup::new();
    let node = setup.program("bin", "node");
    let cargo = setup.program("bin", "cargo");
    let dir = node.parent().unwrap().to_path_buf();
    let tools = block_on(list_in(&[dir], &[]));
    let ids: Vec<_> = tools.iter().map(|tool| tool.id).collect();
    assert_eq!(ids, ["node", "npm", "dotnet", "cargo", "git"]);

    // It can't run.
    assert_eq!(tools[0].status, Status::Problem);
    assert_eq!(tools[0].path.as_ref(), Some(&node));
    assert!(tools[0].problem.is_some());
    for tool in &tools[1..3] {
        assert_eq!(tool.status, Status::NotFound, "{}", tool.id);
        assert_eq!((&tool.path, &tool.version), (&None, &None));
    }
    // It's never run, so it's only found.
    assert_eq!(tools[3].status, Status::Found);
    assert_eq!(tools[3].path.as_ref(), Some(&cargo));
    assert_eq!(tools[3].version, None);
}

/// Where npm is, next to or above Node.js.
fn npm_dir(node: &Path) -> PathBuf {
    let dir = node.parent().unwrap();
    if cfg!(windows) {
        dir.join("node_modules").join("npm")
    } else {
        dir.join("../lib/node_modules/npm")
    }
}

#[test]
fn finds_the_npm_of_this_node_without_running_it() {
    let setup = Setup::new();
    let node = setup.program("node/bin", "node");
    let program = Program {
        found: node.clone(),
        real: node.clone(),
    };
    let npm = npm_dir(&node);
    fs::create_dir_all(npm.join("bin")).unwrap();
    fs::write(npm.join("package.json"), "{\"version\":\"11.5.0\"}").unwrap();
    // Without this file, npm would need a script.
    assert_eq!(find_npm(&program, &[]), None);

    fs::write(npm.join("bin/npm-cli.js"), "").unwrap();
    let real = dunce::canonicalize(&npm).unwrap();
    let found = Some((real.clone(), Some("11.5.0".to_string())));
    assert_eq!(find_npm(&program, &[]), found);
    assert_eq!(find_npm(&program, std::slice::from_ref(&real)), None);

    fs::write(npm.join("package.json"), "{\"version\":\"<b>1.2.3\"}").unwrap();
    assert_eq!(find_npm(&program, &[]), Some((real, None)));
}

#[test]
fn never_uses_an_npm_that_leads_into_a_scan_root() {
    let setup = Setup::new();
    let node = setup.program("node/bin", "node");
    let program = Program {
        found: node.clone(),
        real: node.clone(),
    };
    let root = setup.dir("root");
    let fake = setup.dir("root/npm");
    fs::create_dir(fake.join("bin")).unwrap();
    fs::write(fake.join("bin/npm-cli.js"), "").unwrap();
    fs::write(fake.join("package.json"), "{\"version\":\"1.2.3\"}").unwrap();
    let npm = npm_dir(&node);
    fs::create_dir_all(npm.parent().unwrap()).unwrap();
    link_dir(&fake, &npm);
    assert!(find_npm(&program, &[]).is_some());
    assert_eq!(find_npm(&program, &[root]), None);
}

#[test]
fn npm_tools_get_none_of_the_users_variables() {
    let setup = Setup::new();
    let (program, dir, home) = (
        setup.program("node", "node"),
        setup.dir("work"),
        setup.dir("home"),
    );
    let args = ["tool.js".to_string(), "my-app".to_string()];
    let command = npm_tool_command(&program, &args, &dir, &home);
    let command = command.as_std();
    assert_eq!(command.get_program(), program.as_os_str());
    assert!(command.get_args().eq(["tool.js", "my-app"]));
    assert_eq!(command.get_current_dir(), Some(dir.as_path()));
    let value = |wanted: &str| {
        let mut all = command.get_envs();
        all.find(|(name, _)| *name == wanted).and_then(|(_, v)| v)
    };
    assert_eq!(value("HOME"), Some(home.as_os_str()));
    assert_eq!(value("USERPROFILE"), Some(home.as_os_str()));
    assert_eq!(value("PATH"), Some(system_path().as_os_str()));
    // With `env_clear`, only these are passed on.
    let known = [
        "SystemRoot",
        "ComSpec",
        "HOME",
        "USERPROFILE",
        "APPDATA",
        "LOCALAPPDATA",
        "XDG_CONFIG_HOME",
        "XDG_CACHE_HOME",
        "TEMP",
        "TMP",
        "TMPDIR",
        "PATH",
        "CI",
        "NO_COLOR",
        "NO_UPDATE_NOTIFIER",
        "NEXT_TELEMETRY_DISABLED",
        "NG_CLI_ANALYTICS",
    ];
    for (name, _) in command.get_envs() {
        assert!(known.iter().any(|known| name == *known), "{name:?}");
    }
}

/// Really starts a program that shows its variables. Cargo sets some for tests.
#[test]
fn a_started_npm_tool_really_has_none_of_them() {
    assert!(std::env::var_os("CARGO_MANIFEST_DIR").is_some());
    let setup = Setup::new();
    let (dir, home) = (setup.dir("work"), setup.dir("home"));
    let (program, args) = if cfg!(windows) {
        let windows = std::env::var_os("SystemRoot").unwrap();
        (
            Path::new(&windows).join(r"System32\cmd.exe"),
            vec!["/C", "set"],
        )
    } else {
        (PathBuf::from("/usr/bin/env"), vec![])
    };
    let args: Vec<_> = args.into_iter().map(str::to_string).collect();
    let mut command = npm_tool_command(&program, &args, &dir, &home);
    // Inside: on macOS, it can only start while the runtime is running.
    let output = block_on(async { command.output().await }).unwrap();
    let text = String::from_utf8_lossy(&output.stdout);
    let home = format!("HOME={}", home.display());
    assert!(text.lines().any(|line| line.trim_end() == home), "{text}");
    assert!(!text.contains("CARGO"), "{text}");
}
