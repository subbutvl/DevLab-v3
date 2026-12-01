//! Starts a program and can stop it with **everything it started** (ADR-0008 §11, ADR-0011
//! §9). Stopping only the program itself isn't enough: on Windows, `cmd\git.exe` is a
//! wrapper, so the real git would go on. That's why this uses a job (Windows) or a process
//! group (macOS).

use process_wrap::tokio::{ChildWrapper, CommandWrap};
use std::io;
use std::process::ExitStatus;
use tokio::process::{ChildStderr, ChildStdin, ChildStdout, Command};

/// What to stop when the program has to stop early.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stop {
    /// For everything that writes or uses the network.
    Everything,
    /// Faster, for reads. What the program started may go on.
    OnlyProgram,
}

/// Stops the program, and with [`Stop::Everything`] what it started, when dropped early, as
/// a timeout does.
pub struct Running {
    child: Box<dyn ChildWrapper>,
    running: bool,
}

impl Running {
    pub fn start(command: Command, stop: Stop) -> io::Result<Self> {
        Ok(Self {
            child: wrapped(command, stop).spawn()?,
            running: true,
        })
    }

    pub fn stdin(&mut self) -> Option<ChildStdin> {
        self.child.stdin().take()
    }

    pub fn stdout(&mut self) -> Option<ChildStdout> {
        self.child.stdout().take()
    }

    pub fn stderr(&mut self) -> Option<ChildStderr> {
        self.child.stderr().take()
    }

    /// Only waits for the program itself. The wrapper's own `wait` waits for every process.
    /// After that, dropping this doesn't stop anything: a git hook or signing may have
    /// started `gpg-agent`, which has to go on.
    pub async fn wait(&mut self) -> io::Result<ExitStatus> {
        let status = self.child.inner_mut().wait().await?;
        self.running = false;
        Ok(status)
    }

    /// Stops what the program left running, also after it has finished.
    pub fn stop(&mut self) {
        // It can only fail if they have all finished.
        let _ = self.child.start_kill();
        self.running = false;
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        if self.running {
            self.stop();
        }
    }
}

/// Puts the command in its own job or process group, if needed.
fn wrapped(command: Command, stop: Stop) -> CommandWrap {
    let mut command = CommandWrap::from(command);
    #[cfg(windows)]
    {
        use process_wrap::tokio::{CreationFlags, JobObject};
        // CREATE_NO_WINDOW: otherwise a console window flashes up for every call in release
        // builds. It has to be set here, because `JobObject` replaces the command's flags.
        command.wrap(CreationFlags(0x0800_0000));
        if stop == Stop::Everything {
            command.wrap(JobObject);
        }
    }
    #[cfg(unix)]
    if stop == Stop::Everything {
        command.wrap(process_wrap::tokio::ProcessGroup::leader());
    }
    command
}
