use super::*;
use crate::git::tests::Repo;
use std::fs;
use std::path::PathBuf;
use tauri::async_runtime::block_on;

/// `repo` is a clone of `remote`; `other` is someone else's clone.
struct Setup {
    repo: Repo,
    remote: PathBuf,
    other: PathBuf,
}

/// Plain git, without DevLab's protections. Returns what it printed.
fn git(dir: &Path, args: &[&str]) -> String {
    let output = std::process::Command::new(crate::git::program())
        .arg("-C")
        .arg(dir)
        .args(["-c", "user.name=Other", "-c", "user.email=o@example.com"])
        .args(["-c", "commit.gpgsign=false", "-c", "core.autocrlf=false"])
        .args(args)
        .output()
        .unwrap();
    let error = String::from_utf8_lossy(&output.stderr);
    assert!(output.status.success(), "git {args:?}: {error}");
    String::from_utf8_lossy(&output.stdout).trim().to_string()
}

impl Setup {
    fn new() -> Self {
        let repo = Repo::new();
        let remote = repo.base.join("remote.git");
        let other = repo.base.join("other");
        repo.git(&[
            "init",
            "-q",
            "--bare",
            "-b",
            "main",
            &remote.to_string_lossy(),
        ]);
        repo.git(&["remote", "add", "origin", &remote.to_string_lossy()]);
        repo.write("a.txt", "one\n");
        repo.commit("first");
        repo.git(&["push", "-q", "-u", "origin", "main"]);
        git(
            &repo.base,
            &[
                "clone",
                "-q",
                &remote.to_string_lossy(),
                &other.to_string_lossy(),
            ],
        );
        Self {
            repo,
            remote,
            other,
        }
    }

    fn trusted(&self) -> Trusted {
        Trusted::for_test(&self.repo.path)
    }

    /// Someone else commits a file to `branch` and pushes it.
    fn push_other(&self, branch: &str, file: &str, text: &str) {
        if git(&self.other, &["branch", "--show-current"]) != branch {
            git(&self.other, &["switch", "-q", "-c", branch]);
        }
        fs::write(self.other.join(file), text).unwrap();
        git(&self.other, &["add", "-f", file]);
        git(&self.other, &["commit", "-q", "-m", &format!("add {file}")]);
        git(&self.other, &["push", "-q", "origin", branch]);
    }

    fn here(&self, args: &[&str]) -> String {
        git(&self.repo.path, args)
    }

    fn there(&self, args: &[&str]) -> String {
        git(&self.remote, args)
    }

    fn read(&self, file: &str) -> String {
        fs::read_to_string(self.repo.path.join(file)).unwrap()
    }

    fn fetch(&self) -> AppResult<()> {
        block_on(fetch(&self.trusted(), &Notify::new(), &mut |_| {}))
    }

    fn pull(&self) -> AppResult<Pulled> {
        block_on(pull(&self.trusted(), "main", &Notify::new(), &mut |_| {}))
    }

    fn push(&self, branch: &str, first: bool) -> AppResult<()> {
        let cancel = Notify::new();
        block_on(push(&self.trusted(), branch, first, &cancel, &mut |_| {}))
    }

    fn switch(&self, reference: &str, confirmed: bool) -> AppResult<()> {
        block_on(switch(&self.trusted(), reference, confirmed))
    }

    fn create(&self, name: &str) -> AppResult<()> {
        block_on(create(&self.trusted(), name))
    }
}

fn code<T: std::fmt::Debug>(result: AppResult<T>) -> ErrorCode {
    result.unwrap_err().code
}

#[test]
fn fetches_and_pulls() {
    let setup = Setup::new();
    assert_eq!(setup.pull().unwrap(), Pulled::UpToDate);
    setup.push_other("main", "new.txt", "theirs\n");
    setup.fetch().unwrap();
    assert!(!setup.repo.path.join("new.txt").exists());
    assert_eq!(setup.pull().unwrap(), Pulled::Updated);
    assert_eq!(setup.read("new.txt"), "theirs\n");
}

#[test]
fn pull_never_merges() {
    let setup = Setup::new();
    setup.push_other("main", "theirs.txt", "x");
    setup.repo.write("mine.txt", "x");
    setup.repo.commit("mine");
    let before = setup.here(&["rev-parse", "HEAD"]);
    setup.here(&["config", "pull.rebase", "true"]);
    assert_eq!(code(setup.pull()), ErrorCode::Conflict);
    assert_eq!(setup.here(&["rev-parse", "HEAD"]), before);
    assert!(setup.repo.path.join("mine.txt").exists());
}

/// Plain git overwrites ignored files, such as `.env`, without asking.
#[test]
fn pulling_and_switching_never_overwrite_ignored_files() {
    let setup = Setup::new();
    let exclude = setup.repo.path.join(".git").join("info").join("exclude");
    fs::create_dir_all(exclude.parent().unwrap()).unwrap();
    fs::write(exclude, ".env\n").unwrap();

    setup.push_other("main", ".env", "theirs");
    setup.repo.write(".env", "my secret");
    let error = setup.pull().unwrap_err();
    assert!(error.detail.unwrap().contains(".env"));
    assert_eq!(setup.read(".env"), "my secret");

    let reference = "refs/remotes/origin/main";
    setup.here(&["branch", "-q", "with-env", reference]);
    let error = setup.switch("refs/heads/with-env", true).unwrap_err();
    assert!(error.detail.unwrap().contains(".env"));
    assert_eq!(setup.read(".env"), "my secret");
    assert_eq!(setup.here(&["branch", "--show-current"]), "main");

    // What plain git does:
    setup.here(&["switch", "-q", "with-env"]);
    assert_eq!(setup.read(".env"), "theirs");
}

/// Plain git would stash the changes, and leave conflict markers.
#[test]
fn pull_ignores_settings_that_stash_or_squash() {
    let setup = Setup::new();
    setup.here(&["config", "merge.autoStash", "true"]);
    setup.here(&["config", "branch.main.mergeOptions", "--squash --autostash"]);
    setup.push_other("main", "a.txt", "theirs\n");
    setup.repo.write("a.txt", "mine\n");
    assert!(setup.pull().is_err());
    assert_eq!(setup.read("a.txt"), "mine\n");
    assert_eq!(setup.here(&["stash", "list"]), "");

    setup.repo.write("a.txt", "one\n");
    assert_eq!(setup.pull().unwrap(), Pulled::Updated);
    assert_eq!(setup.here(&["status", "--short"]), "");
    assert_eq!(setup.here(&["log", "-1", "--format=%s"]), "add a.txt");
}

/// Plain git would replace the local branch, or delete the tag.
#[test]
fn fetch_never_changes_local_branches_or_tags() {
    let setup = Setup::new();
    setup.here(&["tag", "only-here"]);
    setup.here(&["config", "fetch.prune", "true"]);
    setup.here(&["config", "fetch.pruneTags", "true"]);
    setup.fetch().unwrap();
    assert_eq!(setup.here(&["tag"]), "only-here");

    setup.here(&["switch", "-q", "-c", "work"]);
    setup.repo.write("mine.txt", "x");
    setup.repo.commit("mine");
    setup.here(&["switch", "-q", "main"]);
    setup.push_other("work", "theirs.txt", "x");
    let refspec = "+refs/heads/work:refs/heads/work";
    setup.here(&["config", "--add", "remote.origin.fetch", refspec]);
    assert_eq!(code(setup.fetch()), ErrorCode::Conflict);
    assert_eq!(code(setup.pull()), ErrorCode::Conflict);
    assert_eq!(setup.here(&["log", "-1", "--format=%s", "work"]), "mine");
}

#[test]
fn pushes_only_this_branch() {
    let setup = Setup::new();
    setup.here(&["config", "push.followTags", "true"]);
    setup.here(&["config", "push.default", "matching"]);
    setup.create("feature/x").unwrap();
    setup.here(&["tag", "-a", "v1", "-m", "v1"]);
    setup.repo.write("b.txt", "x");
    setup.repo.commit("second");

    // The first push has to be confirmed, and only the first one.
    assert_eq!(code(setup.push("feature/x", false)), ErrorCode::Conflict);
    assert_eq!(
        setup.there(&["branch", "--format=%(refname:short)"]),
        "main"
    );
    setup.push("feature/x", true).unwrap();
    assert_eq!(
        setup.there(&["log", "-1", "--format=%s", "feature/x"]),
        "second"
    );
    assert_eq!(setup.there(&["log", "-1", "--format=%s", "main"]), "first");
    assert_eq!(setup.there(&["tag"]), "");
    let upstream = ["rev-parse", "--abbrev-ref", "feature/x@{upstream}"];
    assert_eq!(setup.here(&upstream), "origin/feature/x");
    assert_eq!(code(setup.push("feature/x", true)), ErrorCode::Conflict);
    setup.push("feature/x", false).unwrap();

    // Another branch is checked out by now.
    assert_eq!(code(setup.push("main", false)), ErrorCode::Conflict);
}

#[test]
fn push_never_removes_commits_from_the_remote() {
    let setup = Setup::new();
    setup.push_other("main", "theirs.txt", "x");
    setup.repo.write("mine.txt", "x");
    setup.repo.commit("mine");
    let error = setup.push("main", false).unwrap_err();
    assert_eq!(error.code, ErrorCode::Conflict);
    assert!(error.message.contains("Pull first"));
    let last = setup.there(&["log", "-1", "--format=%s", "main"]);
    assert_eq!(last, "add theirs.txt");

    // The same for a first push, if someone else already has a branch with this name.
    setup.push_other("taken", "taken.txt", "x");
    setup.create("taken").unwrap();
    assert_eq!(code(setup.push("taken", true)), ErrorCode::Conflict);
    let last = setup.there(&["log", "-1", "--format=%s", "taken"]);
    assert_eq!(last, "add taken.txt");
}

#[test]
fn a_hook_can_stop_a_push() {
    let setup = Setup::new();
    setup
        .repo
        .add_hook("pre-push", "echo 'tests failed' >&2; exit 1");
    setup.repo.write("b.txt", "x");
    setup.repo.commit("second");
    let error = setup.push("main", false).unwrap_err();
    assert_eq!(error.code, ErrorCode::GitFailed);
    assert!(error.detail.unwrap().contains("tests failed"));
    assert_eq!(setup.there(&["log", "-1", "--format=%s", "main"]), "first");
}

#[test]
fn cancelling_stops_a_push() {
    let setup = Setup::new();
    setup.repo.add_hook("pre-push", "sleep 3");
    setup.repo.write("b.txt", "x");
    setup.repo.commit("second");
    let cancel = Notify::new();
    let error = block_on(async {
        let repo = setup.trusted();
        let mut ignore = |_| {};
        let cancel_soon = async {
            tokio::time::sleep(Duration::from_millis(1500)).await;
            cancel.notify_one();
        };
        let push = push(&repo, "main", false, &cancel, &mut ignore);
        tokio::join!(push, cancel_soon).0.unwrap_err()
    });
    assert_eq!(error.code, ErrorCode::Cancelled);
    assert!(error.message.contains("Fetch to check"));
    std::thread::sleep(Duration::from_secs(4));
    assert_eq!(setup.there(&["log", "-1", "--format=%s", "main"]), "first");
}

#[test]
fn only_https_and_ssh_are_allowed() {
    assert_eq!(PROTOCOLS, "https:ssh");
    let setup = Setup::new();
    let marker = setup.repo.base.join("ran-ext");
    let marker = marker.to_string_lossy().replace('\\', "/");
    for url in [
        format!("ext::sh -c touch% {marker}"),
        "http://127.0.0.1:1/x".to_string(),
        "git://127.0.0.1:1/x".to_string(),
    ] {
        setup.here(&["remote", "set-url", "origin", &url]);
        let error = setup.fetch().unwrap_err();
        assert!(error.detail.unwrap().contains("not allowed"), "{url}");
        assert!(setup.push("main", false).is_err());
    }
    assert!(setup.repo.payloads_run().is_empty());
}

#[test]
fn never_asks_for_a_password() {
    let setup = Setup::new();
    let script = setup.repo.payload("askpass");
    setup.here(&["config", "core.askPass", &format!("sh -c \"{script}\"")]);
    let mut command = command(&setup.trusted(), &["credential", "fill"]);
    command.env("GIT_CONFIG_NOSYSTEM", "1");
    command.env("GIT_CONFIG_GLOBAL", setup.repo.base.join("none"));
    let input = b"protocol=https\nhost=example.invalid\n\n";
    let mut ignore = |_| {};
    let output = block_on(process::run(
        command,
        Stop::Everything,
        Some(input),
        1024,
        &mut ignore,
    ))
    .unwrap();
    assert_ne!(output.code, Some(0));
    assert!(setup.repo.payloads_run().is_empty());
}

#[test]
fn switches_to_local_and_remote_branches() {
    let setup = Setup::new();
    setup.push_other("feature/x", "x.txt", "x");
    setup.fetch().unwrap();
    setup
        .switch("refs/remotes/origin/feature/x", false)
        .unwrap();
    assert_eq!(setup.read("x.txt"), "x");
    let upstream = ["rev-parse", "--abbrev-ref", "@{upstream}"];
    assert_eq!(setup.here(&upstream), "origin/feature/x");
    setup.switch("refs/heads/main", false).unwrap();
    assert!(!setup.repo.path.join("x.txt").exists());

    // The local branch exists now, and a missing one isn't guessed.
    let again = setup.switch("refs/remotes/origin/feature/x", false);
    assert_eq!(code(again), ErrorCode::Conflict);
    for missing in [
        "refs/heads/nothing",
        "main",
        "-",
        "@{-1}",
        "refs/tags/x",
        "",
    ] {
        assert_eq!(code(setup.switch(missing, true)), ErrorCode::NotFound);
    }
}

#[test]
fn switching_keeps_changes_and_asks_first() {
    let setup = Setup::new();
    setup.here(&["switch", "-q", "-c", "other"]);
    setup.repo.write("a.txt", "other\n");
    setup.repo.commit("other");
    setup.here(&["switch", "-q", "main"]);

    // A new file doesn't get in the way, but it still has to be confirmed.
    setup.repo.write("new.txt", "mine");
    let refused = setup.switch("refs/heads/other", false);
    assert_eq!(code(refused), ErrorCode::Conflict);
    setup.switch("refs/heads/other", true).unwrap();
    assert_eq!(setup.read("new.txt"), "mine");

    // This change does, so git refuses.
    setup.repo.write("a.txt", "mine\n");
    let error = setup.switch("refs/heads/main", true).unwrap_err();
    assert!(error.detail.unwrap().contains("a.txt"));
    assert_eq!(setup.read("a.txt"), "mine\n");
    assert_eq!(setup.here(&["branch", "--show-current"]), "other");
}

#[test]
fn doesnt_switch_or_pull_during_a_merge() {
    let setup = Setup::new();
    setup.here(&["branch", "-q", "other"]);
    let head = setup.here(&["rev-parse", "HEAD"]);
    fs::write(setup.repo.path.join(".git").join("MERGE_HEAD"), head).unwrap();
    let switched = setup.switch("refs/heads/other", true);
    assert_eq!(code(switched), ErrorCode::Conflict);
    assert_eq!(code(setup.create("new")), ErrorCode::Conflict);
    assert_eq!(code(setup.pull()), ErrorCode::Conflict);
}

#[test]
fn creates_branches_with_valid_names_only() {
    let setup = Setup::new();
    setup.here(&["config", "branch.autoSetupMerge", "always"]);
    setup.repo.write("a.txt", "changed\n");
    setup.create("feat/über").unwrap();
    assert_eq!(setup.here(&["branch", "--show-current"]), "feat/über");
    assert_eq!(setup.read("a.txt"), "changed\n");
    assert_eq!(
        block_on(refs::read(&setup.repo.path)).unwrap().upstream,
        None
    );

    for name in [
        "", "-x", "--force", "-", "@{-1}", "HEAD", "@", "a b", "a..b", "a~1", "a:b", "x.lock",
        "a\nb", "a\0b", "/a", "a/",
    ] {
        assert_eq!(
            code(setup.create(name)),
            ErrorCode::InvalidInput,
            "{name:?}"
        );
    }
    for name in ["main", "MAIN", "Feat/Über"] {
        assert_eq!(code(setup.create(name)), ErrorCode::Conflict, "{name}");
    }
}

#[test]
fn creates_a_branch_before_the_first_commit() {
    let repo = Repo::new();
    block_on(create(&Trusted::for_test(&repo.path), "start")).unwrap();
    let refs = block_on(refs::read(&repo.path)).unwrap();
    assert_eq!(refs.current.as_deref(), Some("start"));
}

/// A branch called `-d` can exist: git only refuses it in its own commands.
#[test]
fn refuses_branches_that_look_like_options() {
    let setup = Setup::new();
    setup.here(&["update-ref", "refs/heads/-d", "HEAD"]);
    let result = setup.switch("refs/heads/-d", true);
    assert_eq!(code(result), ErrorCode::InvalidInput);
}
