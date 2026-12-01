//! Branches and remotes, read-only (SPEC-phase-2.md §5). Also decides whether fetching,
//! pulling and pushing are safe here: a repository's settings can make each of them change
//! more than people expect.

use super::changes::{self, Operation};
use super::{
    clean_message, ensure_top_level, failed, run_in, strip_credentials, with_timeout, Output,
    READ_TIMEOUT,
};
use crate::error::AppResult;
use serde::Serialize;
use std::path::Path;

/// Branches sent to the webview.
pub const MAX_BRANCHES: usize = 2_000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Branch {
    /// The full name, such as `refs/remotes/origin/main`. This is what `switch` takes.
    pub reference: String,
    /// `main`, also for a remote branch.
    pub name: String,
    /// None for a local branch.
    pub remote: Option<String>,
    pub current: bool,
    /// Of the last commit, as epoch milliseconds.
    pub time_ms: u64,
    pub subject: String,
}

/// The remote branch that the current branch follows.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Upstream {
    pub remote: String,
    pub branch: String,
    /// It doesn't exist, as far as the last fetch knows.
    pub gone: bool,
    pub ahead: u32,
    pub behind: u32,
    /// Where git keeps its last known state, such as `refs/remotes/origin/main`.
    #[serde(skip)]
    pub tracking: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PushTarget {
    pub remote: String,
    /// Always the same name as the current branch.
    pub branch: String,
    /// Without credentials.
    pub urls: Vec<String>,
    /// The branch doesn't exist there yet, or isn't followed. Ask first.
    pub first: bool,
}

/// Each problem says why DevLab doesn't do something here, or is None.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Refs {
    /// None when HEAD is detached.
    pub current: Option<String>,
    pub has_commits: bool,
    pub operation: Option<Operation>,
    pub upstream: Option<Upstream>,
    pub fetch_from: Option<String>,
    pub fetch_problem: Option<String>,
    pub pull_problem: Option<String>,
    pub push_to: Option<PushTarget>,
    pub push_problem: Option<String>,
    /// The newest first. Shortened with [`Refs::for_webview`].
    pub branches: Vec<Branch>,
    pub total: usize,
}

impl Refs {
    /// Rust needs every branch to check names. The webview gets at most [`MAX_BRANCHES`].
    pub fn for_webview(mut self) -> Self {
        self.branches.truncate(MAX_BRANCHES);
        self
    }
}

/// The settings of remotes and branches. They can contain passwords, so they stay in Rust.
#[derive(Debug, Default)]
pub(super) struct Config(Vec<(String, String)>);

impl Config {
    /// Parses `git config -z --get-regexp`: `key LF value NUL …`. Without a value, it's on.
    fn parse(output: &[u8]) -> Self {
        Self(
            String::from_utf8_lossy(output)
                .split('\0')
                .filter(|entry| !entry.is_empty())
                .map(|entry| entry.split_once('\n').unwrap_or((entry, "true")))
                .map(|(key, value)| (key.to_string(), value.to_string()))
                .collect(),
        )
    }

    pub(super) fn any(&self, test: impl Fn(&str, &str) -> bool) -> bool {
        self.0.iter().any(|(key, value)| test(key, value))
    }

    pub(super) fn all<'a>(&'a self, key: &'a str) -> impl Iterator<Item = &'a str> {
        let found = self.0.iter().filter(move |(name, _)| name == key);
        found.map(|(_, value)| value.as_str())
    }

    /// The last one wins, as in git.
    pub(super) fn get<'a>(&'a self, key: &'a str) -> Option<&'a str> {
        self.all(key).last()
    }

    /// The remotes that have a URL, without duplicates.
    pub(super) fn remotes(&self) -> Vec<&str> {
        let mut remotes = Vec::new();
        for (key, _) in &self.0 {
            let name = key
                .strip_prefix("remote.")
                .and_then(|rest| rest.strip_suffix(".url"));
            if let Some(name) = name.filter(|name| !remotes.contains(name)) {
                remotes.push(name);
            }
        }
        remotes
    }

    /// Why DevLab doesn't use this remote at all.
    fn remote_problem(&self, remote: &str) -> Option<String> {
        if remote.starts_with('-') || !self.remotes().contains(&remote) {
            return Some("This repository's remote isn't set up in a way DevLab supports".into());
        }
        // `git fetch origin` would fetch the whole group.
        if self.get(&format!("remotes.{remote}")).is_some() {
            return Some(format!("“{remote}” is also the name of a group of remotes"));
        }
        // A mirror overwrites and deletes branches.
        let mirror = format!("remote.{remote}.mirror");
        if self.get(&mirror).is_some_and(|value| !is_false(value)) {
            return Some(format!("“{remote}” is set up as a mirror"));
        }
        None
    }

    /// Fetching may only update what git knows about the remote. A setting such as
    /// `+refs/heads/*:refs/heads/*` would replace local branches, with their commits.
    pub(super) fn fetch_problem(&self, remote: &str) -> Option<String> {
        let key = format!("remote.{remote}.fetch");
        let safe = self.all(&key).all(|refspec| {
            let target = refspec.split_once(':').map_or("", |(_, target)| target);
            refspec.starts_with('^') || target.is_empty() || target.starts_with("refs/remotes/")
        });
        self.remote_problem(remote).or_else(|| {
            (!safe).then(|| format!("Fetching from “{remote}” would change local branches or tags"))
        })
    }

    /// Why DevLab doesn't push this branch to this remote.
    fn push_problem(&self, branch: &str, remote: &str) -> Option<String> {
        let key = format!("branch.{branch}.pushremote");
        let chosen = self.get(&key).or_else(|| self.get("remote.pushdefault"));
        self.remote_problem(remote).or_else(|| {
            chosen
                .filter(|chosen| *chosen != remote)
                .map(|_| "This branch is set up to be pushed somewhere else".to_string())
        })
    }
}

fn is_false(value: &str) -> bool {
    matches!(
        value.to_ascii_lowercase().as_str(),
        "false" | "no" | "off" | "0" | ""
    )
}

const CONFIG_ARGS: [&str; 4] = [
    "config",
    "-z",
    "--get-regexp",
    "^(remote|remotes|branch)\\.",
];

fn parse_config(output: Output) -> AppResult<Config> {
    match output.code {
        // There are no such settings.
        Some(1) => Ok(Config::default()),
        _ => Ok(Config::parse(&output.ok()?)),
    }
}

pub(super) async fn read_config(repo: &Path) -> AppResult<Config> {
    parse_config(with_timeout(READ_TIMEOUT, run_in(repo, &CONFIG_ARGS, &[])).await?)
}

/// Reads everything for `repo`, which must be canonical and allowed. Nothing from the
/// repository runs, and nothing is fetched.
pub async fn read(repo: &Path) -> AppResult<Refs> {
    with_timeout(READ_TIMEOUT, async {
        let top = run_in(repo, &["rev-parse", "--show-toplevel"], &[]).await?;
        ensure_top_level(repo, &top.ok()?)?;
        let list_args = [
            "for-each-ref",
            "--sort=-committerdate",
            "--format=%(refname)%00%(symref)%00%(committerdate:unix)%00%(contents:subject)%00",
            "refs/heads",
            "refs/remotes",
        ];
        let (head, commit, config, list, operation) = tokio::try_join!(
            run_in(repo, &["symbolic-ref", "--quiet", "HEAD"], &[]),
            run_in(repo, &["rev-parse", "--quiet", "--verify", "HEAD"], &[]),
            run_in(repo, &CONFIG_ARGS, &[]),
            run_in(repo, &list_args, &[]),
            changes::operation(repo),
        )?;
        // This fails without an error if HEAD is detached.
        let head = match head.code {
            Some(1) => None,
            _ => Some(text(&head.ok()?).trim().to_string()),
        };
        let config = parse_config(config)?;
        let current = head
            .as_deref()
            .and_then(|head| head.strip_prefix("refs/heads/"))
            .map(str::to_string);

        let remotes = config.remotes();
        let branches = parse_branches(&list.ok()?, &remotes, head.as_deref());
        let mut refs = Refs {
            has_commits: commit.code == Some(0),
            operation,
            upstream: None,
            fetch_from: None,
            fetch_problem: None,
            pull_problem: None,
            push_to: None,
            push_problem: None,
            total: branches.len(),
            branches,
            current,
        };
        if let Some(branch) = refs.current.clone().filter(|_| refs.has_commits) {
            refs.upstream = upstream(repo, &branch).await?;
        }
        add_remote_state(repo, &config, &mut refs).await?;
        Ok(refs)
    })
    .await
}

fn text(output: &[u8]) -> String {
    String::from_utf8_lossy(output).into_owned()
}

fn parse_branches(output: &[u8], remotes: &[&str], head: Option<&str>) -> Vec<Branch> {
    let text = text(output);
    let mut fields = text.split('\0').map(|field| field.trim_start_matches('\n'));
    let mut branches = Vec::new();
    while let (Some(reference), Some(symref), Some(time), Some(subject)) =
        (fields.next(), fields.next(), fields.next(), fields.next())
    {
        // Such as `refs/remotes/origin/HEAD`, which only points to another branch.
        if !symref.is_empty() {
            continue;
        }
        let (name, remote) = if let Some(name) = reference.strip_prefix("refs/heads/") {
            (name, None)
        } else if let Some((remote, name)) = split_remote(reference, remotes) {
            (name, Some(remote.to_string()))
        } else {
            continue;
        };
        branches.push(Branch {
            reference: reference.to_string(),
            name: name.to_string(),
            remote,
            current: head == Some(reference),
            time_ms: time.parse::<u64>().unwrap_or_default() * 1000,
            subject: clean_message(subject),
        });
    }
    branches
}

/// Both parts can contain slashes, so the longest remote that fits counts.
fn split_remote<'a>(reference: &'a str, remotes: &[&'a str]) -> Option<(&'a str, &'a str)> {
    let rest = reference.strip_prefix("refs/remotes/")?;
    remotes
        .iter()
        .filter_map(|remote| Some((*remote, rest.strip_prefix(remote)?.strip_prefix('/')?)))
        .max_by_key(|(remote, _)| remote.len())
}

async fn upstream(repo: &Path, branch: &str) -> AppResult<Option<Upstream>> {
    let reference = format!("refs/heads/{branch}");
    let format = "--format=%(refname)%00%(upstream:remotename)%00%(upstream:remoteref)%00\
                  %(upstream)%00%(upstream:track,nobracket)";
    let output = run_in(repo, &["for-each-ref", format, &reference], &[]).await?;
    let text = text(&output.ok()?);
    let found = text
        .lines()
        .map(|line| line.split('\0').collect::<Vec<_>>())
        .find(|fields| fields.first() == Some(&reference.as_str()));
    let Some([_, remote, remote_ref, tracking, track]) = found.as_deref() else {
        return Err(failed("Git returned a branch DevLab can't read."));
    };
    if remote.is_empty() || remote_ref.is_empty() {
        return Ok(None);
    }
    let (ahead, behind) = parse_track(track);
    Ok(Some(Upstream {
        remote: (*remote).to_string(),
        branch: remote_ref
            .strip_prefix("refs/heads/")
            .unwrap_or(remote_ref)
            .to_string(),
        gone: *track == "gone",
        ahead,
        behind,
        tracking: (*tracking).to_string(),
    }))
}

/// "ahead 1, behind 2", "ahead 1", "gone" or nothing.
fn parse_track(track: &str) -> (u32, u32) {
    let count = |name: &str| {
        track
            .split(", ")
            .find_map(|part| part.strip_prefix(name)?.trim().parse().ok())
            .unwrap_or(0)
    };
    (count("ahead"), count("behind"))
}

/// Decides what is possible with the remote.
async fn add_remote_state(repo: &Path, config: &Config, refs: &mut Refs) -> AppResult<()> {
    let remotes = config.remotes();
    let default = ["origin"]
        .into_iter()
        .find(|name| remotes.contains(name))
        .or_else(|| remotes.first().copied().filter(|_| remotes.len() == 1));
    let followed = refs
        .upstream
        .as_ref()
        .map(|upstream| upstream.remote.as_str());

    // `.` means that it follows a local branch.
    match followed.filter(|remote| *remote != ".").or(default) {
        Some(remote) => {
            refs.fetch_problem = config.fetch_problem(remote);
            refs.fetch_from = Some(remote.to_string());
        }
        None => refs.fetch_problem = Some("This repository has no remote called “origin”".into()),
    }

    let Some(branch) = refs.current.clone() else {
        refs.pull_problem = Some("You're not on a branch".into());
        refs.push_problem = Some("You're not on a branch".into());
        return Ok(());
    };
    if !refs.has_commits {
        refs.pull_problem = Some("There are no commits yet".into());
        refs.push_problem = Some("There are no commits yet".into());
        return Ok(());
    }

    refs.pull_problem = match &refs.upstream {
        _ if refs.operation.is_some() => {
            Some("A merge, rebase, cherry-pick or revert is in progress".into())
        }
        None => Some("This branch doesn't follow a remote branch yet".into()),
        Some(upstream) if upstream.remote == "." => {
            Some("This branch follows a local branch".into())
        }
        Some(upstream) if !upstream.tracking.starts_with("refs/remotes/") => {
            Some("This repository's settings don't fetch the branch that this one follows".into())
        }
        Some(_) => refs.fetch_problem.clone(),
    };

    let (remote, first) = match &refs.upstream {
        Some(upstream) if upstream.remote == "." => {
            refs.push_problem = Some("This branch follows a local branch".into());
            return Ok(());
        }
        // A branch made from origin/main follows main, and would be pushed to it.
        Some(upstream) if upstream.branch != branch => {
            refs.push_problem = Some(format!(
                "This branch follows “{}”, which has a different name",
                upstream.branch
            ));
            return Ok(());
        }
        Some(upstream) => (upstream.remote.clone(), upstream.gone),
        None if remotes.contains(&"origin") => ("origin".to_string(), true),
        None => {
            refs.push_problem = Some("This repository has no remote called “origin”".into());
            return Ok(());
        }
    };
    refs.push_problem = config.push_problem(&branch, &remote);
    if refs.push_problem.is_none() {
        // Asks git, because settings can replace parts of the URLs.
        let args = ["remote", "get-url", "--push", "--all", &remote];
        let urls = text(&run_in(repo, &args, &[]).await?.ok()?);
        refs.push_to = Some(PushTarget {
            urls: urls.lines().map(strip_credentials).collect(),
            remote,
            branch,
            first,
        });
    }
    Ok(())
}

#[cfg(test)]
#[path = "refs_tests.rs"]
mod tests;
