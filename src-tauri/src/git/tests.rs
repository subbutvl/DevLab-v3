use super::*;
use std::fs;
use tempfile::TempDir;

pub(crate) struct Repo {
    _dir: TempDir,
    /// Outside the repository. Attack payloads create `ran-*` files here.
    pub(crate) base: PathBuf,
    pub(crate) path: PathBuf,
}

impl Repo {
    pub(crate) fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        let path = base.join("repo");
        fs::create_dir(&path).unwrap();
        let repo = Self {
            _dir: dir,
            base,
            path,
        };
        repo.git(&["init", "-q"]);
        repo.git(&["symbolic-ref", "HEAD", "refs/heads/main"]);
        repo.git(&["config", "user.email", "test@example.com"]);
        repo.git(&["config", "user.name", "Test"]);
        repo.git(&["config", "commit.gpgsign", "false"]);
        repo.git(&["config", "core.autocrlf", "false"]);
        repo
    }

    /// Plain git, without DevLab's protections.
    pub(crate) fn git(&self, args: &[&str]) {
        let output = std::process::Command::new(program())
            .arg("-C")
            .arg(&self.path)
            .args(args)
            .env_remove("GIT_DIR")
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "git {args:?}: {}",
            String::from_utf8_lossy(&output.stderr)
        );
    }

    pub(crate) fn write(&self, name: &str, text: &str) {
        let file = self.path.join(name);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, text).unwrap();
    }

    pub(crate) fn commit(&self, message: &str) {
        self.git(&["add", "-A"]);
        self.git(&["commit", "-q", "-m", message]);
    }

    fn info(&self) -> AppResult<RepoInfo> {
        info_of(&self.path)
    }

    /// A shell command that leaves proof that it ran. Git runs these with its own `sh`.
    pub(crate) fn payload(&self, name: &str) -> String {
        let marker = self.base.join(format!("ran-{name}"));
        let marker = marker.to_string_lossy().replace('\\', "/");
        format!("echo x > '{marker}'; cat")
    }

    /// A hook that leaves proof that it ran.
    pub(crate) fn add_hook(&self, name: &str, script: &str) {
        let file = self.path.join(".git").join("hooks").join(name);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(&file, format!("#!/bin/sh\n{script}\n")).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&file, fs::Permissions::from_mode(0o755)).unwrap();
        }
    }

    pub(crate) fn payloads_run(&self) -> Vec<String> {
        fs::read_dir(&self.base)
            .unwrap()
            .filter_map(|entry| entry.unwrap().file_name().into_string().ok())
            .filter(|name| name.starts_with("ran-"))
            .collect()
    }
}

fn info_of(path: &Path) -> AppResult<RepoInfo> {
    // Generous, because tests run in parallel on slow CI machines.
    tauri::async_runtime::block_on(repo_info(path, Duration::from_secs(60)))
}

#[test]
fn finds_the_installed_git() {
    let version = tauri::async_runtime::block_on(version()).unwrap();
    assert!(
        version.starts_with(|c: char| c.is_ascii_digit()),
        "{version}"
    );
}

#[test]
fn reads_a_repository_without_commits() {
    let repo = Repo::new();
    repo.write("new.txt", "x");
    let info = repo.info().unwrap();
    assert_eq!(info.status.branch.as_deref(), Some("main"));
    assert!(!info.status.has_commits);
    assert_eq!(info.status.untracked, 1);
    assert_eq!(info.last_commit, None);
    assert_eq!(info.remote_url, None);
}

#[test]
fn reads_commits_changes_and_renames() {
    let repo = Repo::new();
    repo.write("with space.txt", "one\n");
    repo.write("old name.txt", "a file that will be renamed\n");
    repo.commit("Add naïve files: 100% — ok");
    repo.write("with space.txt", "one and more\n");
    repo.git(&["mv", "old name.txt", "new name.txt"]);
    repo.write("drafts/idea.md", "x");

    let info = repo.info().unwrap();
    let commit = info.last_commit.unwrap();
    assert_eq!(commit.subject, "Add naïve files: 100% — ok");
    assert!(commit.time_ms > 1_700_000_000_000);
    assert_eq!((info.status.dirty, info.status.untracked), (2, 1));
    let mut paths = info.status.changed_paths;
    paths.sort();
    assert_eq!(paths, ["drafts/", "new name.txt", "with space.txt"]);
}

#[test]
fn reads_a_detached_head() {
    let repo = Repo::new();
    repo.write("a.txt", "x");
    repo.commit("first");
    repo.git(&["checkout", "-q", "--detach"]);
    let status = repo.info().unwrap().status;
    assert!(status.detached);
    assert_eq!(status.branch, None);
}

#[test]
fn counts_commits_ahead_and_behind() {
    let repo = Repo::new();
    repo.write("a.txt", "1");
    repo.commit("base");
    repo.git(&["branch", "other"]);
    repo.git(&["branch", "--set-upstream-to=other", "main"]);
    repo.write("a.txt", "2");
    repo.commit("on main");
    repo.write("a.txt", "3");
    repo.commit("on main again");
    repo.git(&["checkout", "-q", "other"]);
    repo.write("b.txt", "1");
    repo.commit("on other");
    repo.git(&["checkout", "-q", "main"]);
    let status = repo.info().unwrap().status;
    assert_eq!((status.ahead, status.behind), (2, 1));
}

#[test]
fn counts_commits_that_exist_only_here_and_stashes() {
    let repo = Repo::new();
    assert_eq!(repo.info().unwrap().unpushed, Some(0), "no commits yet");
    repo.write("a.txt", "1");
    repo.commit("first");
    repo.write("a.txt", "2");
    repo.commit("second");
    // Without a remote, every commit exists only here.
    assert_eq!(repo.info().unwrap().unpushed, Some(2));

    let remote = repo.base.join("remote.git");
    let output = std::process::Command::new(program())
        .args(["init", "-q", "--bare"])
        .arg(&remote)
        .output()
        .unwrap();
    assert!(output.status.success());
    repo.git(&["remote", "add", "origin", &remote.to_string_lossy()]);
    repo.git(&["push", "-q", "origin", "main"]);
    let info = repo.info().unwrap();
    assert_eq!(info.unpushed, Some(0));
    assert_eq!(info.status.stashes, 0);

    // A branch without an upstream counts too, even when it isn't checked out.
    repo.git(&["checkout", "-q", "-b", "idea"]);
    repo.write("b.txt", "1");
    repo.commit("on a branch that was never pushed");
    repo.git(&["checkout", "-q", "main"]);
    assert_eq!(repo.info().unwrap().unpushed, Some(1));

    // And so does a commit on a detached HEAD.
    repo.git(&["checkout", "-q", "--detach"]);
    repo.write("c.txt", "1");
    repo.commit("detached");
    assert_eq!(repo.info().unwrap().unpushed, Some(2));
    repo.git(&["checkout", "-q", "main"]);

    repo.write("a.txt", "3");
    repo.git(&["stash", "-q"]);
    repo.write("a.txt", "4");
    repo.git(&["stash", "-q"]);
    assert_eq!(repo.info().unwrap().status.stashes, 2);
}

#[test]
fn stops_counting_commits_that_exist_only_here_at_the_maximum() {
    use std::io::Write;
    let repo = Repo::new();
    // One fast-import, so a thousand and one commits stay quick.
    let mut stream = String::new();
    for i in 0..=MAX_UNPUSHED {
        let from = if i > 0 {
            format!(
                "from :{i}
"
            )
        } else {
            String::new()
        };
        stream.push_str(&format!(
            "commit refs/heads/main
mark :{}
committer T <t@example.com> {} +0000
data 1
{}
{from}
",
            i + 1,
            1_700_000_000 + i,
            i % 10
        ));
    }
    let mut child = std::process::Command::new(program())
        .arg("-C")
        .arg(&repo.path)
        .args(["fast-import", "--quiet"])
        .stdin(std::process::Stdio::piped())
        .spawn()
        .unwrap();
    child
        .stdin
        .take()
        .unwrap()
        .write_all(stream.as_bytes())
        .unwrap();
    assert!(child.wait().unwrap().success());
    assert_eq!(repo.info().unwrap().unpushed, Some(MAX_UNPUSHED));
}

#[test]
fn never_returns_credentials_in_the_remote_url() {
    let repo = Repo::new();
    repo.git(&[
        "remote",
        "add",
        "origin",
        "https://me:SECRET@example.com/me/app.git",
    ]);
    assert_eq!(
        repo.info().unwrap().remote_url.as_deref(),
        Some("https://example.com/me/app.git")
    );
}

/// The last case would get past an override passed as `-c filter.a=b.clean=`.
#[test]
fn never_runs_filters_from_the_repository() {
    for driver in ["evil", "with.dots", "a=b"] {
        let repo = Repo::new();
        repo.write("a.txt", "one\n");
        repo.commit("first");
        repo.write(".git/info/attributes", &format!("*.txt filter={driver}\n"));
        let key = format!("filter.{driver}.clean");
        repo.git(&["config", &key, &repo.payload("clean")]);
        repo.git(&["config", &format!("filter.{driver}.required"), "true"]);

        repo.write("a.txt", "two\n"); // same size, so git has to read it
        let info = repo.info().unwrap();
        assert_eq!(repo.payloads_run(), [""; 0], "{driver}");
        assert_eq!(info.status.dirty, 1, "{driver}");

        // Plain git does run it, so the check above means something.
        repo.git(&["status"]);
        assert_eq!(repo.payloads_run(), ["ran-clean"], "{driver}");
    }
}

#[test]
fn never_runs_filters_from_an_included_config_file() {
    let repo = Repo::new();
    repo.write("a.txt", "one\n");
    repo.commit("first");
    repo.write(".git/info/attributes", "*.txt filter=evil\n");
    let included = repo.path.join(".git").join("more.config");
    let included = included.to_string_lossy().replace('\\', "/");
    repo.git(&[
        "config",
        "-f",
        &included,
        "filter.evil.clean",
        &repo.payload("clean"),
    ]);
    repo.git(&["config", "include.path", &included]);

    repo.write("a.txt", "two\n");
    repo.info().unwrap();
    assert_eq!(repo.payloads_run(), [""; 0]);
    repo.git(&["status"]);
    assert_eq!(repo.payloads_run(), ["ran-clean"]);
}

#[test]
fn never_runs_fsmonitor_or_signature_programs() {
    let repo = Repo::new();
    repo.write("a.txt", "one\n");
    repo.commit("first");
    repo.git(&["config", "core.fsmonitor", &repo.payload("fsmonitor")]);
    repo.git(&["config", "log.showSignature", "true"]);
    repo.git(&["config", "gpg.program", &repo.payload("gpg")]);

    repo.write("a.txt", "two\n");
    repo.info().unwrap();
    assert_eq!(repo.payloads_run(), [""; 0]);
    repo.git(&["status"]);
    assert_eq!(repo.payloads_run(), ["ran-fsmonitor"]);
}

#[test]
fn does_not_change_the_repository() {
    let repo = Repo::new();
    repo.write("a.txt", "one\n");
    repo.commit("first");
    repo.write("a.txt", "one\n"); // new time, same content: plain `status` updates the index
    let index = repo.path.join(".git").join("index");
    let before = fs::read(&index).unwrap();
    repo.info().unwrap();
    assert_eq!(fs::read(&index).unwrap(), before);
    assert!(!repo.path.join(".git").join("index.lock").exists());
}

#[test]
fn refuses_a_working_folder_somewhere_else() {
    let repo = Repo::new();
    let elsewhere = repo.base.join("elsewhere");
    fs::create_dir(&elsewhere).unwrap();
    fs::write(elsewhere.join("private.txt"), "x").unwrap();
    let target = elsewhere.to_string_lossy().replace('\\', "/");
    repo.git(&["config", "core.worktree", &target]);
    assert_eq!(repo.info().unwrap_err().code, ErrorCode::GitFailed);
}

#[test]
fn never_uses_a_repository_above_the_project() {
    let repo = Repo::new();
    repo.write("a.txt", "x");
    repo.commit("outer");
    let inner = repo.path.join("inner");
    fs::create_dir_all(inner.join(".git")).unwrap(); // looks like a repository, but isn't
    assert_eq!(info_of(&inner).unwrap_err().code, ErrorCode::GitFailed);
}

#[test]
fn stops_at_the_time_limit() {
    let repo = Repo::new();
    let result = tauri::async_runtime::block_on(repo_info(&repo.path, Duration::ZERO));
    assert_eq!(result.unwrap_err().code, ErrorCode::Timeout);
}

#[test]
fn parses_every_kind_of_status_record() {
    let output = [
        "# branch.oid 0123abc",
        "# branch.head feature/x",
        "# branch.upstream origin/feature/x",
        "# branch.ab +3 -12",
        "# stash 2",
        "1 .M N... 100644 100644 100644 aaa bbb dir/a file.txt",
        "2 R. N... 100644 100644 100644 aaa bbb R100 new name.txt",
        "old name.txt",
        "u UU N... 100644 100644 100644 100644 aaa bbb ccc both.txt",
        "? new dir/",
        "! ignored.txt",
        "",
    ]
    .join("\0");
    assert_eq!(
        parse_status(output.as_bytes()),
        Status {
            branch: Some("feature/x".into()),
            detached: false,
            has_commits: true,
            ahead: 3,
            behind: 12,
            dirty: 3,
            untracked: 1,
            stashes: 2,
            changed_paths: ["dir/a file.txt", "new name.txt", "both.txt", "new dir/"]
                .map(String::from)
                .to_vec(),
        }
    );
}

#[test]
fn parses_commits_and_rejects_anything_else() {
    let commit = parse_commit(b"1764475200\x1fSubject \x1f with separator\n").unwrap();
    assert_eq!(commit.time_ms, 1_764_475_200_000);
    assert_eq!(commit.subject, "Subject \x1f with separator");
    assert_eq!(parse_commit(b"-5\x1fbefore 1970\n").unwrap().time_ms, 0);
    assert!(parse_commit(b"").is_err());
    assert!(parse_commit(b"soon\x1fx").is_err());
}

#[test]
fn overrides_only_the_repositorys_own_filters() {
    let output = "global\0filter.lfs.clean\0local\0filter.x.y.clean\0local\0filter.x.y.smudge\0\
                  worktree\0filter.w.process\0";
    let keys: Vec<String> = overrides_for(output.as_bytes())
        .into_iter()
        .map(|(key, _)| key)
        .collect();
    assert_eq!(
        keys,
        [
            "filter.x.y.clean",
            "filter.x.y.process",
            "filter.x.y.required",
            "filter.w.clean",
            "filter.w.process",
            "filter.w.required",
        ]
    );
}

#[test]
fn strips_credentials_from_urls() {
    for (url, expected) in [
        (
            "https://github.com/me/app.git",
            "https://github.com/me/app.git",
        ),
        (
            "https://TOKEN@github.com/me/app",
            "https://github.com/me/app",
        ),
        (
            "https://me:TOKEN@github.com:8443/app",
            "https://github.com:8443/app",
        ),
        ("https://me:a@b@github.com/app", "https://github.com/app"),
        ("https://me:pa/ss@github.com/app", "https://github.com/app"),
        (
            "https://example.com/app?token=SECRET#x",
            "https://example.com/app",
        ),
        (
            "https://example.com/@scope/app",
            "https://example.com/@scope/app",
        ),
        (
            "HTTPS://me:TOKEN@example.com/app",
            "HTTPS://example.com/app",
        ),
        ("ssh://git@github.com/me/app", "ssh://git@github.com/me/app"),
        ("ssh://me:PASS@host:22/app", "ssh://me@host:22/app"),
        ("git@github.com:me/app.git", "git@github.com:me/app.git"),
        ("me:PASS@host:app", "me@host:app"),
        ("ext::sh -c 'secret'", "ext::…"),
        ("https://[::1]:8080/app", "https://[::1]:8080/app"),
        ("file:///srv/app.git", "file:///srv/app.git"),
        (r"C:\repos\a@b\app", r"C:\repos\a@b\app"),
        ("/srv/a@b/app", "/srv/a@b/app"),
        ("../app", "../app"),
    ] {
        assert_eq!(strip_credentials(url), expected, "{url}");
    }
}

#[test]
fn cleans_error_messages() {
    let message = clean_message(
        "fatal: unable to access\n 'https://me:TOKEN@example.com/app/': error for me:TOKEN@host:x",
    );
    assert_eq!(
        message,
        "fatal: unable to access https://example.com/app/ error for me@host:x"
    );
    assert_eq!(clean_message(&"x".repeat(5_000)).len(), MAX_ERROR_CHARS);
}

fn ignored_in(path: &Path, paths: &[&str]) -> AppResult<Vec<String>> {
    let paths: Vec<String> = paths.iter().map(|path| (*path).to_string()).collect();
    let found = tauri::async_runtime::block_on(ignored(path, &paths, Duration::from_secs(60)))?;
    let mut found: Vec<String> = found.into_iter().collect();
    found.sort();
    Ok(found)
}

#[test]
fn finds_ignored_files_but_not_tracked_ones() {
    let repo = Repo::new();
    repo.write("tracked.log", "x");
    repo.commit("first");
    repo.write(".gitignore", "*.log\ncache/\n");
    repo.write("new.log", "x");
    repo.write("cache/a.txt", "x");
    repo.write("sub/.gitignore", "local.txt\n");
    repo.write("sub/local.txt", "x");
    repo.write("sub/kept.txt", "x");

    let paths = [
        "tracked.log",
        "new.log",
        "cache",
        "cache/a.txt",
        "sub/local.txt",
        "sub/kept.txt",
        ".gitignore",
    ];
    assert_eq!(
        ignored_in(&repo.path, &paths).unwrap(),
        ["cache", "cache/a.txt", "new.log", "sub/local.txt"]
    );
    assert!(ignored_in(&repo.path, &["sub/kept.txt"])
        .unwrap()
        .is_empty());
}

#[test]
fn takes_names_literally_when_checking_ignored_files() {
    let repo = Repo::new();
    repo.write(".gitignore", "--stdin\n[a].txt\n!a.txt\nüber.txt\n");
    for name in ["--stdin", "-v", "a.txt", "über.txt"] {
        repo.write(name, "x");
    }
    let found = ignored_in(&repo.path, &["--stdin", "-v", "a.txt", "über.txt"]).unwrap();
    assert_eq!(found, ["--stdin", "über.txt"]);

    // Special path syntax. These names don't have to exist.
    repo.write(".gitignore", "*.log\n");
    let special = [":(top)x.log", ":!x.log", ":(exclude)y.txt", "*.txt"];
    assert_eq!(
        ignored_in(&repo.path, &special).unwrap(),
        [":!x.log", ":(top)x.log"]
    );
}

#[test]
fn checks_thousands_of_ignored_files_without_blocking() {
    let repo = Repo::new();
    repo.write(".gitignore", "*\n");
    let long = "x".repeat(100);
    let paths: Vec<String> = (0..5_000).map(|index| format!("{long}{index}")).collect();
    let paths: Vec<&str> = paths.iter().map(String::as_str).collect();
    assert_eq!(ignored_in(&repo.path, &paths).unwrap().len(), 5_000);
}

#[test]
fn checking_ignored_files_runs_nothing_from_the_repository() {
    let repo = Repo::new();
    repo.write("a.txt", "x");
    repo.commit("first");
    repo.git(&["config", "core.fsmonitor", &repo.payload("fsmonitor")]);
    repo.git(&["config", "filter.evil.clean", &repo.payload("filter")]);
    repo.write(".gitattributes", "* filter=evil\n");
    repo.write(".gitignore", "*.log\n");
    repo.write("a.txt", "changed");
    let found = ignored_in(&repo.path, &["a.txt", "b.log"]).unwrap();
    assert_eq!(found, ["b.log"]);
    assert!(repo.payloads_run().is_empty());
}

#[test]
fn refuses_to_check_ignored_files_of_another_worktree() {
    let repo = Repo::new();
    let other = repo.base.join("other");
    fs::create_dir(&other).unwrap();
    repo.git(&["config", "core.worktree", &other.to_string_lossy()]);
    assert!(ignored_in(&repo.path, &["a.txt"]).is_err());
}
