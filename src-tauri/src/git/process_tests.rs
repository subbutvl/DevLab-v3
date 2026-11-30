use super::*;
use crate::error::ErrorCode;
use crate::git::tests::Repo;
use crate::git::{base_command, set_repo, with_timeout};
use std::path::{Path, PathBuf};
use std::time::Instant;
use tauri::async_runtime::block_on;

/// The git that DevLab finds, and on Windows also the wrapper in `cmd`. Tests that are
/// started from Git Bash find the real git first, but apps usually find the wrapper.
fn programs() -> Vec<PathBuf> {
    let mut programs = vec![PathBuf::from(crate::git::program())];
    let wrapper = PathBuf::from(r"C:\Program Files\Git\cmd\git.exe");
    if cfg!(windows) && wrapper.is_file() {
        programs.push(wrapper);
    }
    programs
}

fn command_with(program: &Path, repo: &Path, args: &[&str]) -> Command {
    let mut command = base_command(&[], std::iter::empty());
    set_repo(&mut command, repo, args);
    if program == Path::new(crate::git::program()) {
        return command;
    }
    // The same command, but with another git.
    let template = command.as_std();
    let mut other = Command::new(program);
    other.args(template.get_args());
    for (name, value) in template.get_envs() {
        match value {
            Some(value) => other.env(name, value),
            None => other.env_remove(name),
        };
    }
    other
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .kill_on_drop(true);
    other
}

fn run_plain(command: Command, input: Option<&[u8]>, max: u64) -> AppResult<Output> {
    block_on(run(command, Stop::Everything, input, max, &mut |_| {}))
}

fn wait_for(file: &Path) {
    let start = Instant::now();
    while !file.exists() {
        assert!(start.elapsed() < Duration::from_secs(60), "{file:?}");
        std::thread::sleep(Duration::from_millis(20));
    }
}

/// The reason for this module: stopping only `git.exe` let the push finish.
#[test]
fn a_stopped_push_never_reaches_the_remote() {
    for program in programs() {
        let repo = Repo::new();
        repo.write("a.txt", "x");
        repo.commit("first");
        let remote = repo.base.join("remote.git");
        repo.git(&["init", "-q", "--bare", &remote.to_string_lossy()]);
        repo.git(&["remote", "add", "origin", &remote.to_string_lossy()]);
        let (started, finished) = (repo.base.join("started"), repo.base.join("finished"));
        let unix = |path: &Path| path.to_string_lossy().replace('\\', "/");
        repo.add_hook(
            "pre-push",
            &format!(
                "touch '{}'\nsleep 3\ntouch '{}'",
                unix(&started),
                unix(&finished)
            ),
        );

        let args = ["push", "origin", "refs/heads/main:refs/heads/main"];
        let command = command_with(&program, &repo.path, &args);
        block_on(async {
            let mut ignore = |_| {};
            let push = run(command, Stop::Everything, None, 1024, &mut ignore);
            let hook_started = async {
                while !started.exists() {
                    tokio::time::sleep(Duration::from_millis(20)).await;
                }
            };
            tokio::select! {
                result = push => panic!("{program:?} finished: {:?}", result.map(|o| o.stderr)),
                () = hook_started => {}
            }
        });
        std::thread::sleep(Duration::from_secs(5));
        assert!(!finished.exists(), "{program:?}: the hook went on");
        let pushed = remote.join("refs").join("heads").join("main");
        assert!(!pushed.exists(), "{program:?}: the push went on");
    }
}

#[test]
fn a_timeout_stops_git() {
    for program in programs() {
        let repo = Repo::new();
        let finished = repo.base.join("finished");
        let alias = format!(
            "alias.slow=!sleep 3; touch '{}'",
            finished.to_string_lossy().replace('\\', "/")
        );
        let command = command_with(&program, &repo.path, &["-c", &alias, "slow"]);
        let start = Instant::now();
        let mut ignore = |_| {};
        let result = block_on(with_timeout(
            Duration::from_millis(800),
            run(command, Stop::Everything, None, 1024, &mut ignore),
        ));
        assert_eq!(result.err().unwrap().code, ErrorCode::Timeout);
        assert!(start.elapsed() < Duration::from_millis(2_500));
        std::thread::sleep(Duration::from_secs(4));
        assert!(!finished.exists(), "{program:?}");
    }
}

/// Like `gpg-agent`: it must keep running, and must not make DevLab wait.
#[test]
fn a_program_left_running_is_left_alone() {
    let repo = Repo::new();
    let finished = repo.base.join("finished");
    let alias = format!(
        "alias.leave=!echo done; (sleep 6; touch '{}') &",
        finished.to_string_lossy().replace('\\', "/")
    );
    let start = Instant::now();
    let program = PathBuf::from(crate::git::program());
    let command = command_with(&program, &repo.path, &["-c", &alias, "leave"]);
    let output = run_plain(command, None, 1024).unwrap();
    assert_eq!(output.code, Some(0));
    assert_eq!(output.stdout, b"done\n");
    assert!(start.elapsed() < Duration::from_secs(5));
    wait_for(&finished);
}

/// The end of a long hook log usually says what went wrong.
#[test]
fn keeps_the_start_of_the_output_and_the_end_of_the_errors() {
    let repo = Repo::new();
    let script = "alias.long=!i=0; while [ $i -lt 4000 ]; do echo \"line $i of the log\"; \
                  echo \"line $i of the log\" >&2; i=$((i+1)); done; echo the-reason >&2";
    let program = PathBuf::from(crate::git::program());
    let command = command_with(&program, &repo.path, &["-c", script, "long"]);
    let output = run_plain(command, None, 1000).unwrap();
    assert!(output.truncated);
    assert_eq!(output.stdout.len(), 1000);
    assert!(output.stdout.starts_with(b"line 0 of the log\n"));
    assert!(output.stderr.len() <= MAX_STDERR);
    assert!(output.stderr.ends_with("the-reason\n"));
    assert!(!output.stderr.contains("line 0 of"));
}

#[test]
fn sends_large_input_while_reading_large_output() {
    let repo = Repo::new();
    let input = "0123456789abcde\n".repeat(60_000);
    let program = PathBuf::from(crate::git::program());
    let args = ["-c", "alias.echo=!cat", "echo"];
    let command = command_with(&program, &repo.path, &args);
    let output = run_plain(command, Some(input.as_bytes()), 8 * 1024 * 1024).unwrap();
    assert_eq!(output.stdout, input.as_bytes());
    assert!(!output.truncated);
}

#[test]
fn finds_progress_and_nothing_else() {
    let progress = |step: &str, percent| {
        Some(Progress {
            step: step.to_string(),
            percent,
        })
    };
    let line = "Receiving objects:  45% (9/20), 1.2 MiB | 3 MiB/s";
    assert_eq!(parse_progress(line), progress("Receiving objects", 45));
    assert_eq!(
        parse_progress("remote: Counting objects: 100% (5/5), done."),
        progress("Counting objects", 100)
    );
    for other in [
        "",
        "Everything up-to-date",
        "remote: https://user:secret@example.com: 50% off",
        "fatal: 50 problems",
        "Writing objects: 101% (1/1)",
        "Writing objects: -1%",
        ": 5%",
        "<b>x</b>: 5%",
        &format!("{}: 5%", "x".repeat(MAX_LINE)),
    ] {
        assert_eq!(parse_progress(other), None, "{other}");
    }
}

#[test]
fn reports_each_step_once_even_in_pieces() {
    let mut lines = ProgressLines::default();
    let mut seen = Vec::new();
    let text = "Writing objects:  50% (1/2)\rWriting objects:  50% (1/2)\r\
                Writing objects: 100% (2/2), done.\nTotal 2\n";
    for bytes in text.as_bytes().chunks(7) {
        lines.add(bytes, &mut |progress| seen.push(progress.percent));
    }
    assert_eq!(seen, [50, 100]);
}
