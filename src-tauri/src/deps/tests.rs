use super::*;
use crate::health::tests::link_dir;
use std::ffi::OsStr;
use std::fs;
use std::time::Instant;
use tauri::async_runtime::block_on;

/// A shell, only for tests. `unix` and `windows` (PowerShell) do the same.
fn shell(unix: &str, windows: &str) -> Command {
    if cfg!(windows) {
        let mut command = Command::new("powershell.exe");
        command.args(["-NoProfile", "-NonInteractive", "-Command", windows]);
        command
    } else {
        let mut command = Command::new("/bin/sh");
        command.args(["-c", unix]);
        command
    }
}

fn run_for(command: Command, limit: Duration) -> AppResult<Output> {
    block_on(run(command, &AtomicBool::new(false), limit))
}

#[test]
fn only_known_tools_are_accepted() {
    assert_eq!(Tool::parse("npm").unwrap(), Tool::Npm);
    assert_eq!(Tool::parse("dotnet").unwrap(), Tool::Dotnet);
    for id in ["", "pnpm", "yarn", "cargo", "NPM", "npm ", "../npm", "node"] {
        assert_eq!(
            Tool::parse(id).unwrap_err().code,
            ErrorCode::InvalidInput,
            "{id:?}"
        );
    }
}

#[test]
fn the_commands_only_read() {
    let changing = [
        "install", "i", "ci", "add", "update", "up", "upgrade", "fix", "restore", "remove",
        "--force", "exec", "run",
    ];
    for tool in [Tool::Npm, Tool::Dotnet] {
        for args in tool.commands() {
            assert!(
                args.contains(&"--json") || args.contains(&"json"),
                "{args:?}"
            );
            for arg in args {
                assert!(!changing.contains(arg), "{tool:?} {args:?}");
            }
        }
    }
    for args in Tool::Dotnet.commands() {
        assert!(args.contains(&"--no-restore"), "{args:?}");
    }
}

#[test]
fn the_stack_folder_must_be_a_folder_inside_the_project() {
    let temp = tempfile::tempdir().unwrap();
    let base = dunce::canonicalize(temp.path()).unwrap();
    let project = base.join("project");
    fs::create_dir_all(project.join("web/app")).unwrap();
    fs::create_dir_all(base.join("outside")).unwrap();
    fs::write(project.join("file.txt"), "x").unwrap();
    link_dir(&base.join("outside"), &project.join("link"));

    assert_eq!(stack_dir(&project, "").unwrap(), project);
    assert_eq!(
        stack_dir(&project, "web/app").unwrap(),
        project.join("web").join("app")
    );
    let outside = base.join("outside").display().to_string();
    for (root, code) in [
        ("..", ErrorCode::NotAllowed),
        ("../outside", ErrorCode::NotAllowed),
        ("web/../../outside", ErrorCode::NotAllowed),
        ("./web", ErrorCode::NotAllowed),
        (outside.as_str(), ErrorCode::NotAllowed),
        ("/", ErrorCode::NotAllowed),
        ("link", ErrorCode::NotAllowed),
        ("file.txt", ErrorCode::InvalidInput),
        ("gone", ErrorCode::NotFound),
    ] {
        assert_eq!(
            stack_dir(&project, root).unwrap_err().code,
            code,
            "{root:?}"
        );
    }
    #[cfg(windows)]
    for root in [
        r"..\outside",
        r"web\..\..\outside",
        r"C:\Windows",
        r"\\server\share",
    ] {
        assert_eq!(
            stack_dir(&project, root).unwrap_err().code,
            ErrorCode::NotAllowed,
            "{root:?}"
        );
    }
}

#[test]
fn a_different_case_is_the_same_folder_where_the_system_says_so() {
    let temp = tempfile::tempdir().unwrap();
    let project = dunce::canonicalize(temp.path()).unwrap();
    fs::create_dir_all(project.join("Web")).unwrap();
    let found = stack_dir(&project, "web");
    if cfg!(windows) {
        assert!(is_within(&found.unwrap(), &project));
    } else if let Ok(found) = found {
        // macOS ignores case too; the real folder is still inside.
        assert!(is_within(&found, &project));
    }
}

#[test]
fn keeps_the_output_and_the_exit_code_even_when_the_tool_fails() {
    let output = run_for(
        shell(
            "printf '{\"a\":1}'; printf 'oops\\n' >&2; exit 1",
            "[Console]::Out.Write('{\"a\":1}'); [Console]::Error.WriteLine('oops'); exit 1",
        ),
        Duration::from_secs(30),
    )
    .unwrap();
    assert_eq!(output.exit_code, Some(1));
    assert_eq!(output.stdout, "{\"a\":1}");
    assert_eq!(output.stderr, "oops");
}

#[test]
fn stops_a_tool_that_takes_too_long() {
    let start = Instant::now();
    let error = run_for(
        shell("sleep 30", "Start-Sleep -Seconds 30"),
        Duration::from_millis(500),
    )
    .unwrap_err();
    assert_eq!(error.code, ErrorCode::Timeout);
    assert!(start.elapsed() < Duration::from_secs(15));
}

#[test]
fn cancelling_stops_the_tool() {
    let cancel = AtomicBool::new(false);
    let start = Instant::now();
    let error = block_on(async {
        let running = run(
            shell("sleep 30", "Start-Sleep -Seconds 30"),
            &cancel,
            Duration::from_secs(60),
        );
        let stop = async {
            tokio::time::sleep(Duration::from_millis(300)).await;
            cancel.store(true, Ordering::Relaxed);
        };
        tokio::join!(running, stop).0
    })
    .unwrap_err();
    assert_eq!(error.code, ErrorCode::Cancelled);
    assert!(start.elapsed() < Duration::from_secs(15));

    // Cancelled before it started: nothing runs.
    let error = block_on(run(
        shell("exit 0", "exit 0"),
        &AtomicBool::new(true),
        Duration::from_secs(5),
    ))
    .unwrap_err();
    assert_eq!(error.code, ErrorCode::Cancelled);
}

#[test]
fn a_missing_program_is_a_clear_error() {
    let error = run_for(
        Command::new("devlab-no-such-program"),
        Duration::from_secs(5),
    )
    .unwrap_err();
    assert_eq!(error.code, ErrorCode::LaunchFailed);
}

#[test]
fn reads_at_most_the_cap_and_says_there_was_more() {
    let bytes = [b'x'; 100];
    let (kept, over) = block_on(read_capped(&bytes[..], 40));
    assert_eq!((kept.len(), over), (40, true));
    let (kept, over) = block_on(read_capped(&bytes[..], 100));
    assert_eq!((kept.len(), over), (100, false));
}

#[test]
fn stderr_is_plain_and_short() {
    let mut bytes = b"\x1b[31mnpm error\x1b[0m code ENOLOCK\r\n\n\tsecond\x07\n".to_vec();
    for n in 0..100 {
        bytes.extend_from_slice(format!("line {n}\n").as_bytes());
    }
    let clean = clean_stderr(&bytes);
    let lines: Vec<&str> = clean.lines().collect();
    assert_eq!(lines[0], "npm error code ENOLOCK");
    assert_eq!(lines[1], " second");
    assert_eq!(lines.len(), MAX_STDERR_LINES);
}

fn envs(command: &Command) -> Vec<(String, Option<String>)> {
    command
        .as_std()
        .get_envs()
        .map(|(name, value)| {
            (
                name.to_string_lossy().into_owned(),
                value.map(|value| value.to_string_lossy().into_owned()),
            )
        })
        .collect()
}

fn env<'a>(all: &'a [(String, Option<String>)], name: &str) -> Option<&'a Option<String>> {
    all.iter()
        .rev()
        .find(|(key, _)| key.eq_ignore_ascii_case(name))
        .map(|(_, value)| value)
}

#[test]
fn npm_runs_through_node_without_scripts_and_with_only_system_programs() {
    let node = tools::Node {
        program: PathBuf::from("node-program"),
        version: "26.0.0".into(),
        npm_cli: PathBuf::from("npm").join("bin").join("npm-cli.js"),
    };
    let dir = Path::new("project");
    let command = npm_command(&node, NPM_AUDIT, dir);
    let std = command.as_std();
    assert_eq!(std.get_program(), OsStr::new("node-program"));
    let args: Vec<&OsStr> = std.get_args().collect();
    assert_eq!(args[0], node.npm_cli.as_os_str());
    assert_eq!(&args[1..], [OsStr::new("audit"), OsStr::new("--json")]);
    assert_eq!(std.get_current_dir(), Some(dir));
    let all = envs(&command);
    assert_eq!(
        env(&all, "npm_config_ignore_scripts"),
        Some(&Some("true".into()))
    );
    assert_eq!(
        env(&all, "npm_config_update_notifier"),
        Some(&Some("false".into()))
    );
    let path = env(&all, "PATH").cloned().flatten().unwrap();
    assert!(!path.contains("node"), "{path}");
}

#[test]
fn dotnet_keeps_the_users_home_and_settings() {
    let dir = Path::new("project");
    let command = dotnet_command(Path::new("dotnet-program"), DOTNET_VULNERABLE, dir, None);
    let std = command.as_std();
    let args: Vec<&OsStr> = std.get_args().collect();
    assert_eq!(
        args,
        DOTNET_VULNERABLE.iter().map(OsStr::new).collect::<Vec<_>>()
    );
    assert_eq!(std.get_current_dir(), Some(dir));
    let all = envs(&command);
    assert_eq!(env(&all, "DOTNET_CLI_HOME"), None);
    assert_eq!(
        env(&all, "DOTNET_CLI_TELEMETRY_OPTOUT"),
        Some(&Some("1".into()))
    );

    let file = Path::new("project").join("App.sln");
    let command = dotnet_command(
        Path::new("dotnet-program"),
        DOTNET_OUTDATED,
        dir,
        Some(&file),
    );
    let args: Vec<&OsStr> = command.as_std().get_args().collect();
    assert_eq!(args[0], OsStr::new("list"));
    assert_eq!(args[1], file.as_os_str());
    assert_eq!(args[2], OsStr::new("package"));
    assert_eq!(args.len(), DOTNET_OUTDATED.len() + 1);
}

#[test]
fn dotnet_gets_the_only_solution_or_else_the_only_project() {
    let temp = tempfile::tempdir().unwrap();
    let dir = dunce::canonicalize(temp.path()).unwrap();
    assert_eq!(dotnet_target(&dir), None);

    fs::write(dir.join("Api.csproj"), "<Project />").unwrap();
    assert_eq!(dotnet_target(&dir), Some(dir.join("Api.csproj")));

    // A solution and a project in one folder, which .NET alone can't choose from.
    fs::write(dir.join("App.sln"), "").unwrap();
    assert_eq!(dotnet_target(&dir), Some(dir.join("App.sln")));

    // Two solutions: .NET's own message says why.
    fs::write(dir.join("Other.slnx"), "").unwrap();
    assert_eq!(dotnet_target(&dir), None);

    // Two projects and no solution.
    let two = dir.join("two");
    fs::create_dir(&two).unwrap();
    fs::write(two.join("A.csproj"), "").unwrap();
    fs::write(two.join("B.fsproj"), "").unwrap();
    assert_eq!(dotnet_target(&two), None);

    // A folder with a project's name isn't one.
    let folder = dir.join("folder");
    fs::create_dir_all(folder.join("Fake.csproj")).unwrap();
    fs::write(folder.join("Real.CSPROJ"), "").unwrap();
    assert_eq!(dotnet_target(&folder), Some(folder.join("Real.CSPROJ")));
}
