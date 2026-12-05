//! Runs a tool that creates a project, and reports its output (ADR-0011 §9).

use crate::error::{AppError, AppResult, ErrorCode};
use crate::running::{Running, Stop};
use std::pin::pin;
use std::process::Stdio;
use std::sync::{Mutex, PoisonError};
use std::time::Duration;
use tokio::io::{AsyncRead, AsyncReadExt};
use tokio::process::Command;
use tokio::sync::Notify;

/// What a tool left running can keep its output open.
const OUTPUT_GRACE: Duration = Duration::from_secs(2);
const MAX_LINE_CHARS: usize = 500;
/// Lines that are reported. The rest is read, so the tool never waits, and dropped.
const MAX_LINES: usize = 2_000;

/// Plain text: without control characters, colors, or characters that hide or reorder text.
pub(crate) fn clean_line(bytes: &[u8]) -> String {
    let text = String::from_utf8_lossy(bytes);
    let mut clean = String::new();
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\u{1b}' {
            skip_escape(&mut chars);
        } else if c == '\t' {
            clean.push(' ');
        } else {
            clean.push(c);
        }
    }
    crate::security::text::readable(&clean, MAX_LINE_CHARS)
}

/// The rest of a sequence such as `ESC [ 3 1 m`, or of `ESC ] … BEL` for titles and links.
fn skip_escape(chars: &mut std::iter::Peekable<std::str::Chars<'_>>) {
    match chars.next() {
        Some('[') => while chars.next().is_some_and(|c| !('@'..='~').contains(&c)) {},
        Some(']') => {
            while let Some(c) = chars.next() {
                if c == '\u{7}' || (c == '\u{1b}' && chars.next_if_eq(&'\\').is_some()) {
                    return;
                }
            }
        }
        _ => {}
    }
}

/// Splits output into lines. `\r` also ends one: tools use it to write over a line.
struct Lines<'a> {
    line: Vec<u8>,
    report: &'a Reporter<'a>,
}

struct Reporter<'a> {
    count: Mutex<usize>,
    max_lines: usize,
    on_line: &'a (dyn Fn(String) + Send + Sync),
}

impl Reporter<'_> {
    fn add(&self, bytes: &[u8]) {
        let line = clean_line(bytes);
        if line.trim().is_empty() {
            return;
        }
        let mut count = self.count.lock().unwrap_or_else(PoisonError::into_inner);
        *count += 1;
        if *count <= self.max_lines {
            (self.on_line)(line);
        } else if *count == self.max_lines + 1 {
            (self.on_line)("The rest of the output isn't shown.".to_string());
        }
    }
}

impl Lines<'_> {
    fn add(&mut self, bytes: &[u8]) {
        for &byte in bytes {
            if matches!(byte, b'\r' | b'\n') {
                self.end();
            } else if self.line.len() < 4 * MAX_LINE_CHARS {
                self.line.push(byte);
            }
        }
    }

    fn end(&mut self) {
        if !self.line.is_empty() {
            self.report.add(&self.line);
            self.line.clear();
        }
    }
}

async fn read_lines(mut source: impl AsyncRead + Unpin, report: &Reporter<'_>) {
    let mut lines = Lines {
        line: Vec::new(),
        report,
    };
    let mut buffer = vec![0; 8 * 1024];
    // If it can't be read any more, the exit code still says what happened.
    while let Ok(count @ 1..) = source.read(&mut buffer).await {
        lines.add(&buffer[..count]);
    }
    lines.end();
}

/// Runs the tool without input until it ends, is cancelled or takes too long. Then
/// everything that it started is stopped, also after it succeeded. It fails unless the
/// tool says that it succeeded.
pub async fn run(
    command: Command,
    cancel: &Notify,
    limit: Duration,
    on_line: &(dyn Fn(String) + Send + Sync),
) -> AppResult<()> {
    let status = run_to_end(command, cancel, limit, Some(MAX_LINES), on_line).await?;
    if status.success() {
        return Ok(());
    }
    let code = status
        .code()
        .map_or_else(|| "a signal".to_string(), |code| code.to_string());
    Err(AppError::new(
        ErrorCode::LaunchFailed,
        "The tool didn't finish successfully. Its output says why.",
    )
    .with_detail(format!("It ended with {code}.")))
}

/// Like [`run`], but returns how the tool ended instead of failing when it says it failed.
/// After `max_lines` lines (all of them with None), the rest isn't reported.
pub async fn run_to_end(
    mut command: Command,
    cancel: &Notify,
    limit: Duration,
    max_lines: Option<usize>,
    on_line: &(dyn Fn(String) + Send + Sync),
) -> AppResult<std::process::ExitStatus> {
    command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    let failed = |message: &str| AppError::new(ErrorCode::LaunchFailed, message);
    let mut tool = Running::start(command, Stop::Everything)
        .map_err(|error| failed("Couldn't start the tool.").with_detail(error.to_string()))?;
    let (Some(stdout), Some(stderr)) = (tool.stdout(), tool.stderr()) else {
        return Err(failed("Couldn't read the tool's output."));
    };
    let report = Reporter {
        count: Mutex::new(0),
        max_lines: max_lines.unwrap_or(usize::MAX - 1),
        on_line,
    };
    let mut read = pin!(async {
        tokio::join!(read_lines(stdout, &report), read_lines(stderr, &report));
    });

    let mut reading = true;
    let mut time_out = pin!(tokio::time::sleep(limit));
    let result = loop {
        tokio::select! {
            status = tool.wait() => break status.map_err(|error| {
                failed("Couldn't wait for the tool.").with_detail(error.to_string())
            }),
            () = &mut read, if reading => reading = false,
            () = cancel.notified() => {
                break Err(AppError::new(ErrorCode::Cancelled, "Cancelled."));
            }
            () = &mut time_out => {
                break Err(AppError::new(
                    ErrorCode::Timeout,
                    "The tool took too long, so DevLab stopped it.",
                ));
            }
        }
    };
    tool.stop();
    if reading {
        // The tool's last lines can say what went wrong.
        let _ = tokio::time::timeout(OUTPUT_GRACE, read).await;
    }
    result
}

#[cfg(test)]
#[path = "run_tests.rs"]
mod tests;
