//! Starts git, reads its output, and can stop it with **everything it started** (see
//! [`crate::running`]).
//!
//! Stopping only `git` isn't enough. On Windows, `cmd\git.exe` is a wrapper that starts the
//! real git: without the wrapper, the real one goes on, and a "cancelled" push still
//! reaches the remote. So writes and network commands run in their own job (Windows) or
//! process group (macOS). Reads don't: on Windows, a job doubled the time of each call
//! (from 48 to 95 ms), and what is left of a read can't change anything.

use super::{failed, Output};
use crate::error::AppResult;
use crate::running::Running;
pub(super) use crate::running::Stop;
use std::collections::VecDeque;
use std::io;
use std::pin::pin;
use std::time::Duration;
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWriteExt};
use tokio::process::Command;

const MAX_STDERR: usize = 16 * 1024;
/// Programs that git leaves running (such as `gpg-agent`) can keep its output open. What
/// git itself wrote is read long before this.
const OUTPUT_GRACE: Duration = Duration::from_secs(2);
/// A longer line isn't progress.
const MAX_LINE: usize = 300;

/// One line of git's progress, such as "Receiving objects" with 45 percent.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Progress {
    pub step: String,
    pub percent: u8,
}

/// Runs the command and keeps the first `max_stdout` bytes of its output and the last 16 KB
/// of its errors. The rest is read too, so git never waits for a full pipe. Dropping the
/// future stops git.
pub(super) async fn run(
    command: Command,
    stop: Stop,
    input: Option<&[u8]>,
    max_stdout: u64,
    on_progress: &mut (dyn FnMut(Progress) + Send),
) -> AppResult<Output> {
    let mut command = command;
    if input.is_some() {
        command.stdin(std::process::Stdio::piped());
    }
    let mut git = Running::start(command, stop).map_err(|error| {
        let message = if error.kind() == io::ErrorKind::NotFound {
            "Git isn't installed, or isn't on the PATH."
        } else {
            "Couldn't start git."
        };
        failed(message).with_detail(error.to_string())
    })?;
    let stdin = git.stdin();
    let (Some(stdout), Some(stderr)) = (git.stdout(), git.stderr()) else {
        return Err(failed("Couldn't read git's output."));
    };

    let limit = usize::try_from(max_stdout).unwrap_or(usize::MAX);
    let (mut out, mut truncated) = (Vec::new(), false);
    let mut errors = VecDeque::new();
    let mut lines = ProgressLines::default();
    let status = async {
        let mut read = pin!(async {
            tokio::try_join!(
                read_all(stdout, |bytes| {
                    let kept = bytes.len().min(limit - out.len());
                    out.extend_from_slice(&bytes[..kept]);
                    truncated |= kept < bytes.len();
                }),
                read_all(stderr, |bytes| {
                    errors.extend(bytes);
                    let extra = errors.len().saturating_sub(MAX_STDERR);
                    errors.drain(..extra);
                    lines.add(bytes, on_progress);
                }),
            )
        });
        // At the same time as reading, so that neither side waits for the other. Git may
        // stop early, so a failed write isn't an error: its exit code says what happened.
        let mut finish = pin!(async {
            let write = async {
                if let (Some(mut stdin), Some(input)) = (stdin, input) {
                    let _ = stdin.write_all(input).await;
                    let _ = stdin.shutdown().await;
                }
            };
            tokio::join!(write, git.wait()).1
        });
        tokio::select! {
            result = &mut read => {
                result?;
                finish.await
            }
            status = &mut finish => {
                if let Ok(result) = tokio::time::timeout(OUTPUT_GRACE, read).await {
                    result?;
                }
                status
            }
        }
    }
    .await
    .map_err(|error| failed("Couldn't read git's output.").with_detail(error.to_string()))?;

    Ok(Output {
        truncated,
        code: status.code(),
        stdout: out,
        stderr: String::from_utf8_lossy(errors.make_contiguous()).into_owned(),
    })
}

async fn read_all(
    mut source: impl AsyncRead + Unpin,
    mut each: impl FnMut(&[u8]),
) -> io::Result<()> {
    let mut buffer = vec![0; 16 * 1024];
    loop {
        match source.read(&mut buffer).await? {
            0 => return Ok(()),
            count => each(&buffer[..count]),
        }
    }
}

/// Finds progress in git's errors. Git ends these lines with `\r`, to write over them.
#[derive(Default)]
struct ProgressLines {
    line: Vec<u8>,
    last: Option<Progress>,
}

impl ProgressLines {
    /// Reports only changes.
    fn add(&mut self, bytes: &[u8], report: &mut (dyn FnMut(Progress) + Send)) {
        for &byte in bytes {
            if !matches!(byte, b'\r' | b'\n') {
                if self.line.len() <= MAX_LINE {
                    self.line.push(byte);
                }
                continue;
            }
            let progress = parse_progress(&String::from_utf8_lossy(&self.line));
            self.line.clear();
            if progress.is_some() && progress != self.last {
                self.last.clone_from(&progress);
                progress.into_iter().for_each(&mut *report);
            }
        }
    }
}

/// "Receiving objects:  45% (9/20), 1.2 MiB | 3 MiB/s". Everything else is ignored: lines
/// from the remote or a hook can say anything.
fn parse_progress(line: &str) -> Option<Progress> {
    if line.len() > MAX_LINE {
        return None;
    }
    let line = line.strip_prefix("remote: ").unwrap_or(line);
    let (step, rest) = line.split_once(':')?;
    let percent = rest.trim_start().split_once('%')?.0.parse().ok()?;
    let step = step.trim();
    let plain = !step.is_empty() && step.chars().all(|c| c.is_alphabetic() || c == ' ');
    (plain && percent <= 100).then(|| Progress {
        step: step.to_string(),
        percent,
    })
}

#[cfg(test)]
#[path = "process_tests.rs"]
mod tests;
