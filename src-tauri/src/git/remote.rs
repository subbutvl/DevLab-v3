//! Sets the library's remote (SPEC-phase-3.md §5, ADR-0009 §9). Like all writes, this needs
//! a [`Trusted`] repository. Nothing is fetched or pushed here.

use super::refs::{self, Config, Refs};
use super::write::{self, INDEX_TIMEOUT};
use crate::error::{AppError, AppResult, ErrorCode};
use crate::security::trusted::Trusted;
use serde::Serialize;
use std::path::Path;

const NAME: &str = "origin";
const MAX_URL: usize = 500;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Change {
    Add,
    /// It was never used, so nothing in the repository belongs to the old address.
    Replace,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteState {
    /// Of `origin`, without credentials.
    url: Option<String>,
    /// Why DevLab doesn't set it here, or None.
    problem: Option<String>,
}

/// Only plain `https` and SSH addresses, without a password. The native question shows the
/// address, so it may only have characters that can't disguise it.
pub fn check_url(url: &str) -> AppResult<()> {
    let invalid = || {
        AppError::invalid_input(
            "Enter an address like https://example.com/me/library.git or \
             git@example.com:me/library.git.",
        )
    };
    let plain = |c: char| c.is_ascii_alphanumeric() || "-._~/:@%+[]".contains(c);
    if url.is_empty() || url.len() > MAX_URL || !url.chars().all(plain) || url.contains("::") {
        return Err(invalid());
    }
    let (user, host, path) = if let Some(rest) = url.strip_prefix("https://") {
        if rest.contains('@') {
            return Err(AppError::invalid_input(
                "Leave out the name, password or token. Git saves them in another place.",
            ));
        }
        let (host, path) = rest.split_once('/').ok_or_else(invalid)?;
        (None, host, path)
    } else if let Some(rest) = url.strip_prefix("ssh://") {
        let (authority, path) = rest.split_once('/').ok_or_else(invalid)?;
        let (user, host) = split_user(authority);
        (user, host, path)
    } else if url.contains("://") {
        return Err(invalid());
    } else {
        let (authority, path) = url.split_once(':').ok_or_else(invalid)?;
        let (user, host) = split_user(authority);
        // `C:/folder` is a local folder.
        if host.len() < 2 || host.contains(':') {
            return Err(invalid());
        }
        (user, host, path)
    };
    let (name, port) = match host.split_once(':') {
        Some((name, port)) => (name, Some(port)),
        None => (host, None),
    };
    let word = |text: &str| {
        text.starts_with(|c: char| c.is_ascii_alphanumeric())
            && text
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || "-._".contains(c))
    };
    // `parse` alone would accept a plus sign.
    let port_ok = port.is_none_or(|port| {
        port.bytes().all(|b| b.is_ascii_digit()) && port.parse::<u16>().is_ok_and(|n| n > 0)
    });
    // An `@` in the path can be the end of a password, as in `name:pass@host:path`.
    let path_ok = !path.trim_matches('/').is_empty()
        && !path.starts_with('-')
        && !path.contains('@')
        && !path.contains(':');
    if word(name) && port_ok && user.is_none_or(word) && path_ok {
        Ok(())
    } else {
        Err(invalid())
    }
}

fn split_user(authority: &str) -> (Option<&str>, &str) {
    match authority.rsplit_once('@') {
        Some((user, host)) => (Some(user), host),
        None => (None, authority),
    }
}

/// What setting the remote would do, or why DevLab doesn't. It never replaces one that was
/// used: what git knows about the old one would stay. Then the first push to the new one
/// wouldn't ask.
fn possible(config: &Config, refs: &Refs) -> Result<Change, &'static str> {
    const ELSEWHERE: &str = "Change the remote in a terminal: this repository already uses one";
    let remotes = config.remotes();
    let followed = refs
        .branches
        .iter()
        .any(|branch| branch.remote.as_deref() == Some(NAME))
        || config.any(|key, value| {
            key.starts_with("branch.") && key.ends_with("remote") && value == NAME
        });
    if followed {
        return Err(ELSEWHERE);
    }
    // Other settings, such as a second address for pushing, would still apply.
    let only = |allowed: &[&str]| {
        !config.any(|key, _| {
            key.strip_prefix("remote.origin.")
                .is_some_and(|setting| !allowed.contains(&setting))
        })
    };
    if remotes.is_empty() && only(&[]) {
        return Ok(Change::Add);
    }
    let one_url = config.all("remote.origin.url").count() == 1;
    let safe = config.fetch_problem(NAME).is_none();
    if remotes == [NAME] && one_url && safe && only(&["url", "fetch"]) {
        return Ok(Change::Replace);
    }
    Err(ELSEWHERE)
}

async fn read(repo: &Path) -> AppResult<(Config, Refs)> {
    let refs = refs::read(repo).await?;
    Ok((refs::read_config(repo).await?, refs))
}

/// Nothing from the repository runs.
pub async fn state(repo: &Path) -> AppResult<RemoteState> {
    let (config, refs) = read(repo).await?;
    Ok(RemoteState {
        url: config
            .get("remote.origin.url")
            .map(super::strip_credentials),
        problem: possible(&config, &refs).err().map(str::to_string),
    })
}

/// Only call this after the user confirmed `url` in the native dialog.
pub async fn set(repo: &Trusted, url: &str) -> AppResult<()> {
    check_url(url)?;
    let (config, refs) = read(repo.path()).await?;
    let args = match possible(&config, &refs) {
        Ok(Change::Add) => ["remote", "add", NAME, url],
        Ok(Change::Replace) => ["remote", "set-url", NAME, url],
        Err(problem) => return Err(AppError::new(ErrorCode::Conflict, format!("{problem}."))),
    };
    let message = "Git couldn't set the remote.";
    write::write(repo, &args, &[], INDEX_TIMEOUT, message).await
}

/// The question in the native dialog. `url` passed [`check_url`].
pub fn confirmation(url: &str) -> String {
    format!(
        "{url}\n\nWhen you push, DevLab sends the library and its history to this address. \
         Everyone who can see it there can read them.\n\nNothing is sent now."
    )
}

#[cfg(test)]
#[path = "remote_tests.rs"]
mod tests;
