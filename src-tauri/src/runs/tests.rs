use super::*;
use crate::health::tests::link_dir;
use std::fs;
use std::sync::Mutex;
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

fn run_shell(
    command: Command,
    cancel: &AtomicBool,
    limit: Duration,
) -> (AppResult<Finished>, Vec<String>) {
    let lines = Mutex::new(Vec::new());
    let on_line = |line| lines.lock().unwrap().push(line);
    let result = block_on(run(command, cancel, limit, &Redactor::new([]), &on_line));
    (result, lines.into_inner().unwrap())
}

#[test]
fn only_known_tools_run() {
    assert_eq!(Tool::parse("npm").unwrap(), Tool::Npm);
    assert_eq!(Tool::parse("dotnet").unwrap(), Tool::Dotnet);
    for id in ["", "pnpm", "cargo", "sh", "npm run build", "../npm"] {
        assert_eq!(
            Tool::parse(id).unwrap_err().code,
            ErrorCode::InvalidInput,
            "{id:?}"
        );
    }
}

#[test]
fn npm_runs_only_the_scripts_named_build_and_test_as_they_are_now() {
    let temp = tempfile::tempdir().unwrap();
    let dir = dunce::canonicalize(temp.path()).unwrap();
    fs::write(
        dir.join("package.json"),
        "\u{feff}{\"scripts\":{\"build\":\"tsc -b && vite build\",\"postbuild\":\"node done.js\",\"pretest\":\"x\",\"test\":42}}",
    )
    .unwrap();
    let plan = plan(Tool::Npm, Kind::Build, &dir).unwrap();
    assert_eq!(plan.command_line, "npm run build");
    // npm also runs `prebuild` and `postbuild`, so they are part of what is confirmed.
    let names: Vec<_> = plan
        .scripts
        .iter()
        .map(|s| (s.name.as_str(), s.command.as_str()))
        .collect();
    assert_eq!(
        names,
        [
            ("build", "tsc -b && vite build"),
            ("postbuild", "node done.js")
        ]
    );
    let cli = Path::new("npm-cli.js");
    assert_eq!(
        arguments(Tool::Npm, Kind::Build, &plan, Some(cli)),
        ["npm-cli.js", "run", "build"]
    );
    // A script that isn't text isn't one.
    assert_eq!(
        super::plan(Tool::Npm, Kind::Test, &dir).unwrap_err().code,
        ErrorCode::NotFound
    );

    fs::write(dir.join("package.json"), "{ not json").unwrap();
    assert_eq!(
        super::plan(Tool::Npm, Kind::Build, &dir).unwrap_err().code,
        ErrorCode::InvalidInput
    );
}

#[test]
fn package_json_is_never_read_through_a_link() {
    let temp = tempfile::tempdir().unwrap();
    let base = dunce::canonicalize(temp.path()).unwrap();
    let (project, outside) = (base.join("project"), base.join("outside"));
    fs::create_dir_all(&project).unwrap();
    fs::create_dir_all(outside.join("package.json")).unwrap();
    // A folder with the name, or a link to one, isn't a file.
    link_dir(&outside.join("package.json"), &project.join("package.json"));
    assert_eq!(
        plan(Tool::Npm, Kind::Build, &project).unwrap_err().code,
        ErrorCode::InvalidInput
    );
    assert!(plan(Tool::Npm, Kind::Build, &base.join("gone")).is_err());
}

#[test]
fn dotnet_names_the_solution_or_project_it_runs() {
    let temp = tempfile::tempdir().unwrap();
    let dir = dunce::canonicalize(temp.path()).unwrap();
    let none = plan(Tool::Dotnet, Kind::Test, &dir).unwrap();
    assert_eq!(none.command_line, "dotnet test");
    assert_eq!(arguments(Tool::Dotnet, Kind::Test, &none, None), ["test"]);

    fs::write(dir.join("Api.csproj"), "<Project />").unwrap();
    fs::write(dir.join("App.sln"), "").unwrap();
    let plan = plan(Tool::Dotnet, Kind::Build, &dir).unwrap();
    assert_eq!(plan.command_line, "dotnet build App.sln");
    assert!(plan.scripts.is_empty());
    let file = dir.join("App.sln").display().to_string();
    assert_eq!(
        arguments(Tool::Dotnet, Kind::Build, &plan, None),
        ["build", file.as_str()]
    );
}

#[test]
fn keeps_the_users_path_so_the_build_finds_its_tools() {
    let command = command(Path::new("node"), &["x".to_string()], Path::new("dir"));
    let std = command.as_std();
    assert!(std
        .get_envs()
        .all(|(name, _)| !name.eq_ignore_ascii_case("PATH")));
    assert_eq!(std.get_current_dir(), Some(Path::new("dir")));
}

#[test]
fn only_one_runs_at_a_time() {
    let first = RunGuard::take().unwrap();
    assert_eq!(
        RunGuard::take().err().map(|e| e.code),
        Some(ErrorCode::Conflict)
    );
    drop(first);
    drop(RunGuard::take().unwrap());
}

#[test]
fn reports_passed_and_failed_with_the_output() {
    let cancel = AtomicBool::new(false);
    let (result, lines) = run_shell(
        shell("echo built; exit 0", "Write-Output built; exit 0"),
        &cancel,
        Duration::from_secs(30),
    );
    let finished = result.unwrap();
    assert_eq!(
        (finished.outcome, finished.exit_code),
        (Outcome::Passed, Some(0))
    );
    assert_eq!(lines, ["built"]);

    let (result, lines) = run_shell(
        shell(
            "echo 'test failed' >&2; exit 3",
            "[Console]::Error.WriteLine('test failed'); exit 3",
        ),
        &cancel,
        Duration::from_secs(30),
    );
    let finished = result.unwrap();
    assert_eq!(
        (finished.outcome, finished.exit_code),
        (Outcome::Failed, Some(3))
    );
    assert_eq!(lines, ["test failed"]);
}

#[test]
fn stop_and_the_time_limit_end_it() {
    let cancel = AtomicBool::new(false);
    let start = Instant::now();
    let (result, _) = run_shell(
        shell("sleep 30", "Start-Sleep -Seconds 30"),
        &cancel,
        Duration::from_millis(500),
    );
    assert_eq!(result.unwrap().outcome, Outcome::TimedOut);

    let redactor = Redactor::new([]);
    let stopped = block_on(async {
        let running = run(
            shell("sleep 30", "Start-Sleep -Seconds 30"),
            &cancel,
            Duration::from_secs(60),
            &redactor,
            &|_| {},
        );
        let stop = async {
            tokio::time::sleep(Duration::from_millis(300)).await;
            cancel.store(true, Ordering::Relaxed);
        };
        tokio::join!(running, stop).0
    })
    .unwrap();
    assert_eq!(
        (stopped.outcome, stopped.exit_code),
        (Outcome::Stopped, None)
    );
    assert!(start.elapsed() < Duration::from_secs(20));
}

#[test]
fn a_program_that_cant_start_is_an_error() {
    let (result, _) = run_shell(
        Command::new("devlab-no-such-program"),
        &AtomicBool::new(false),
        Duration::from_secs(5),
    );
    assert_eq!(result.unwrap_err().code, ErrorCode::LaunchFailed);
}

#[test]
fn keeps_the_last_lines_and_hides_secrets() {
    let cancel = AtomicBool::new(false);
    let lines = Mutex::new(Vec::new());
    let on_line = |line| lines.lock().unwrap().push(line);
    let redactor = Redactor::new([("MY_TOKEN".to_string(), "abcdefgh12345678".to_string())]);
    let command = shell(
        "i=1; while [ $i -le 2300 ]; do echo line $i; i=$((i+1)); done; echo secret abcdefgh12345678",
        "1..2300 | ForEach-Object { \"line $_\" }; 'secret abcdefgh12345678'",
    );
    let finished = block_on(run(
        command,
        &cancel,
        Duration::from_secs(60),
        &redactor,
        &on_line,
    ))
    .unwrap();
    assert_eq!(finished.outcome, Outcome::Passed);
    assert_eq!(finished.last_lines.len(), KEPT_LINES);
    assert_eq!(
        finished.last_lines.first().map(String::as_str),
        Some("line 2102")
    );
    assert_eq!(
        finished.last_lines.last().map(String::as_str),
        Some("secret [hidden]")
    );
    let shown = lines.into_inner().unwrap();
    assert_eq!(shown.len(), SHOWN_LINES + 1);
    assert_eq!(shown.first().map(String::as_str), Some("line 1"));
    assert!(shown.iter().all(|line| !line.contains("abcdefgh12345678")));
}
