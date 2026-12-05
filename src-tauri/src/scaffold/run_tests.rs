use super::*;
use std::path::Path;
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

fn run_shell(command: Command, limit: u64) -> (AppResult<()>, Vec<String>) {
    let lines = Mutex::new(Vec::new());
    let on_line = |line| lines.lock().unwrap().push(line);
    let cancel = Notify::new();
    let result = block_on(run(
        command,
        &cancel,
        Duration::from_millis(limit),
        &on_line,
    ));
    (result, lines.into_inner().unwrap())
}

#[test]
fn lines_are_plain_text() {
    for (bytes, clean) in [
        (&b"\x1b[31mred\x1b[0m text"[..], "red text"),
        (b"\x1b]8;;https://evil.example\x07link\x1b]8;;\x07", "link"),
        (b"\x1b]0;title\x1b\\after", "after"),
        (b"a\tb\x08\x00c", "a bc"),
        ("safe\u{202e}txt\u{200b}".as_bytes(), "safetxt"),
        (b"\xff\xfe bytes", "\u{fffd}\u{fffd} bytes"),
        (b"ends with \x1b", "ends with "),
        (b"ends with \x1b[31", "ends with "),
        (b"ends with \x1b]0;x", "ends with "),
    ] {
        assert_eq!(clean_line(bytes), clean, "{bytes:?}");
    }
    assert_eq!(clean_line(&[b'x'; 5_000]).len(), MAX_LINE_CHARS);
}

#[test]
fn limits_lines_and_keeps_reading() {
    let lines = Mutex::new(Vec::new());
    let on_line = |line| lines.lock().unwrap().push(line);
    let report = Reporter {
        count: Mutex::new(0),
        max_lines: MAX_LINES,
        on_line: &on_line,
    };
    let mut parts = Lines {
        line: Vec::new(),
        report: &report,
    };
    parts.add(b"one\r\ntwo\r");
    parts.add(b"thr");
    parts.add(b"ee\n\n  \nlast");
    parts.end();
    assert_eq!(*lines.lock().unwrap(), ["one", "two", "three", "last"]);
    parts.add("x\n".repeat(3 * MAX_LINES).as_bytes());
    let lines = lines.lock().unwrap();
    assert_eq!(lines.len(), MAX_LINES + 1);
    assert!(lines.last().unwrap().contains("isn't shown"));
}

#[test]
fn reports_both_outputs_and_the_exit_code() {
    let (result, mut lines) = run_shell(
        shell(
            "echo out; echo err >&2; exit 0",
            "[Console]::Out.WriteLine('out'); [Console]::Error.WriteLine('err')",
        ),
        60_000,
    );
    result.unwrap();
    lines.sort();
    assert_eq!(lines, ["err", "out"]);

    let (result, lines) = run_shell(
        shell(
            "echo why; exit 7",
            "[Console]::Out.WriteLine('why'); exit 7",
        ),
        60_000,
    );
    let error = result.unwrap_err();
    assert_eq!(error.code, ErrorCode::LaunchFailed);
    assert!(error.detail.unwrap().contains('7'));
    assert_eq!(lines, ["why"]);

    let (result, _) = run_shell(Command::new("devlab-does-not-exist"), 60_000);
    assert_eq!(result.unwrap_err().code, ErrorCode::LaunchFailed);
}

/// It starts another process that writes `finished` after 4 s, and shows when that started.
fn with_child(dir: &Path, wait: bool) -> Command {
    let path = |name: &str| dir.join(name).to_string_lossy().replace('\\', "/");
    let (started, finished) = (path("started"), path("finished"));
    let unix = format!(
        "(touch '{started}'; sleep 4; touch '{finished}') & while [ ! -e '{started}' ]; do sleep 0.1; done; {}",
        if wait { "wait" } else { "exit 0" }
    );
    let child =
        format!("New-Item '{started}' | Out-Null; Start-Sleep 4; New-Item '{finished}' | Out-Null");
    let windows = format!(
        "$p = Start-Process powershell.exe -PassThru -WindowStyle Hidden -ArgumentList '-NoProfile','-Command',\"{child}\"; while (-not (Test-Path '{started}')) {{ Start-Sleep -Milliseconds 100 }}; {}",
        if wait { "$p.WaitForExit()" } else { "exit 0" }
    );
    shell(&unix, &windows)
}

fn check_child_stopped(dir: &Path) {
    assert!(dir.join("started").exists(), "the child never started");
    std::thread::sleep(Duration::from_secs(6));
    assert!(!dir.join("finished").exists(), "the child went on");
}

#[test]
fn cancelling_stops_everything_it_started() {
    let dir = tempfile::tempdir().unwrap();
    let command = with_child(dir.path(), true);
    let cancel = Notify::new();
    let result = block_on(async {
        let running = run(command, &cancel, Duration::from_secs(60), &|_| {});
        // With a limit: if the child never starts, the test fails instead of waiting forever.
        let stop = async {
            let waiting = Instant::now();
            while !dir.path().join("started").exists()
                && waiting.elapsed() < Duration::from_secs(60)
            {
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
            cancel.notify_one();
        };
        tokio::join!(running, stop).0
    });
    assert_eq!(result.unwrap_err().code, ErrorCode::Cancelled);
    check_child_stopped(dir.path());
}

#[test]
fn a_finished_tool_leaves_nothing_running() {
    let dir = tempfile::tempdir().unwrap();
    let (result, _) = run_shell(with_child(dir.path(), false), 60_000);
    result.unwrap();
    check_child_stopped(dir.path());
}

#[test]
fn a_slow_tool_is_stopped() {
    let started = Instant::now();
    let (result, _) = run_shell(shell("sleep 60", "Start-Sleep 60"), 500);
    assert_eq!(result.unwrap_err().code, ErrorCode::Timeout);
    assert!(started.elapsed() < Duration::from_secs(30));
}

#[test]
fn a_cancel_before_the_start_counts() {
    let cancel = Notify::new();
    cancel.notify_one();
    let command = shell("sleep 60", "Start-Sleep 60");
    let result = block_on(run(command, &cancel, Duration::from_secs(60), &|_| {}));
    assert_eq!(result.unwrap_err().code, ErrorCode::Cancelled);
}
