use super::*;
use crate::error::ErrorCode;
use crate::git::changes::ChangeKind;
use crate::git::tests::Repo;
use tauri::async_runtime::block_on;

impl Repo {
    /// What plain git prints.
    fn ask(&self, args: &[&str]) -> String {
        let output = std::process::Command::new(crate::git::program())
            .arg("-C")
            .arg(&self.path)
            .args(args)
            .output()
            .unwrap();
        String::from_utf8_lossy(&output.stdout).trim().to_string()
    }

    fn hash(&self, name: &str) -> String {
        self.ask(&["rev-parse", name])
    }

    fn start_of(&self, all: bool) -> Start {
        block_on(start(&self.path, all)).unwrap()
    }

    fn page(&self, start: &[String], skip: usize) -> LogPage {
        block_on(log(&self.path, start, skip)).unwrap()
    }

    fn info_of(&self, name: &str) -> CommitInfo {
        block_on(commit(&self.path, &self.hash(name))).unwrap()
    }

    fn diff_of(&self, name: &str, path: &str) -> Diff {
        block_on(diff(&self.path, &self.hash(name), path, None)).unwrap()
    }

    /// `main` with a merged branch `side`.
    fn with_merge() -> Self {
        let repo = Self::new();
        repo.write("a.txt", "one\n");
        repo.commit("first");
        repo.git(&["switch", "-q", "-c", "side"]);
        repo.write("side.txt", "side\n");
        repo.commit("side");
        repo.git(&["switch", "-q", "main"]);
        repo.write("main.txt", "main\n");
        repo.commit("main");
        repo.git(&["merge", "-q", "--no-ff", "-m", "merge", "side"]);
        repo
    }
}

fn subjects(page: &LogPage) -> Vec<&str> {
    page.commits.iter().map(|c| c.subject.as_str()).collect()
}

#[test]
fn a_repository_without_commits_has_no_history() {
    let repo = Repo::new();
    let found = repo.start_of(true);
    assert!(found.start.is_empty() && found.labels.is_empty());
    let page = repo.page(&found.start, 0);
    assert!(page.commits.is_empty() && !page.more);
}

#[test]
fn lists_commits_before_their_parents() {
    let repo = Repo::with_merge();
    let found = repo.start_of(false);
    assert_eq!(found.start, [repo.hash("main")]);
    let page = repo.page(&found.start, 0);
    assert!(!page.more);
    assert_eq!(page.commits.len(), 4);
    assert_eq!(page.commits[0].subject, "merge");
    assert_eq!(
        page.commits[0].parents,
        [repo.hash("main^1"), repo.hash("side")]
    );
    assert_eq!(page.commits[0].author, "Test");
    assert!(page.commits[0].time_ms > 1_700_000_000_000);
    assert_eq!(page.commits[3].subject, "first");
    assert!(page.commits[3].parents.is_empty());
}

#[test]
fn labels_branches_tags_and_a_detached_head() {
    let repo = Repo::with_merge();
    repo.git(&["tag", "light"]);
    repo.git(&["tag", "-a", "v1", "-m", "v1", "side"]);
    repo.git(&["tag", "a-file", "main:a.txt"]);
    repo.git(&["update-ref", "refs/remotes/origin/main", "side"]);
    repo.git(&[
        "symbolic-ref",
        "refs/remotes/origin/HEAD",
        "refs/remotes/origin/main",
    ]);
    let labels = |repo: &Repo| {
        let found = repo.start_of(false);
        let mut labels: Vec<_> = found
            .labels
            .into_iter()
            .map(|label| (label.name, label.kind, label.hash))
            .collect();
        labels.sort_by(|a, b| a.0.cmp(&b.0));
        labels
    };
    let label = |name: &str, kind, at: &str| (name.to_string(), kind, repo.hash(at));
    let mut expected = vec![
        label("light", LabelKind::Tag, "main"),
        label("main", LabelKind::Branch, "main"),
        label("origin/main", LabelKind::Remote, "side"),
        label("side", LabelKind::Branch, "side"),
        label("v1", LabelKind::Tag, "side"), // the commit, not the tag's own object
    ];
    assert_eq!(labels(&repo), expected);
    repo.git(&["switch", "-q", "--detach", "side"]);
    expected.insert(0, label("HEAD", LabelKind::Head, "side"));
    assert_eq!(labels(&repo), expected);
}

#[test]
fn shows_one_branch_or_all_of_them() {
    let repo = Repo::with_merge();
    repo.git(&["switch", "-q", "--orphan", "other"]);
    repo.write("other.txt", "x");
    repo.commit("another root");
    repo.git(&["switch", "-q", "main"]);
    let one = repo.page(&repo.start_of(false).start, 0);
    assert!(!subjects(&one).contains(&"another root"));
    let all = repo.page(&repo.start_of(true).start, 0);
    assert_eq!(all.commits.len(), 5);
    assert!(subjects(&all).contains(&"another root"));
}

/// With HEAD as the start, a new commit would move every page.
#[test]
fn pages_dont_move_when_there_are_new_commits() {
    let repo = Repo::new();
    for index in 0..PAGE + 5 {
        repo.git(&["commit", "-q", "--allow-empty", "-m", &format!("c{index}")]);
    }
    let start = repo.start_of(false).start;
    let first = repo.page(&start, 0);
    assert_eq!(first.commits.len(), PAGE);
    assert!(first.more);
    repo.git(&["commit", "-q", "--allow-empty", "-m", "new"]);
    let second = repo.page(&start, PAGE);
    assert_eq!(subjects(&second), ["c4", "c3", "c2", "c1", "c0"]);
    assert!(!second.more);
    assert_eq!(repo.page(&start, 0), first);
    assert!(repo.page(&start, 5000).commits.is_empty());
}

#[test]
fn only_accepts_full_hashes() {
    let repo = Repo::with_merge();
    let head = repo.hash("HEAD");
    let upper = head.to_uppercase();
    for bad in [
        "--all",
        "HEAD",
        "main",
        "",
        "--output=x",
        &head[..12],
        &upper,
        &format!("{head}\n--all"),
        &format!("^{}", &head[1..]),
    ] {
        let code = |error: AppError| error.code;
        let listed = block_on(log(&repo.path, &[bad.to_string()], 0));
        assert_eq!(listed.map_err(code), Err(ErrorCode::InvalidInput), "{bad}");
        let shown = block_on(commit(&repo.path, bad));
        assert_eq!(shown.map_err(code), Err(ErrorCode::InvalidInput), "{bad}");
        let compared = block_on(diff(&repo.path, bad, "a.txt", None));
        assert_eq!(
            compared.map_err(code),
            Err(ErrorCode::InvalidInput),
            "{bad}"
        );
    }
    let missing = "0".repeat(40);
    assert!(block_on(commit(&repo.path, &missing)).is_err());
    let blob = repo.hash("main:a.txt");
    assert!(block_on(commit(&repo.path, &blob)).is_err());
}

#[test]
fn shows_first_commits_renames_and_merges() {
    let repo = Repo::with_merge();
    let first = repo.info_of("main~2");
    let names = |info: &CommitInfo| {
        let files = info.files.iter();
        files.map(|f| (f.path.clone(), f.kind)).collect::<Vec<_>>()
    };
    assert_eq!(names(&first), [("a.txt".into(), ChangeKind::Added)]);
    assert!(repo.diff_of("main~2", "a.txt").text.contains("+one"));

    // What the merge brought into main.
    let merge = repo.info_of("main");
    assert_eq!(names(&merge), [("side.txt".into(), ChangeKind::Added)]);
    assert_eq!(merge.parents.len(), 2);
    assert!(repo.diff_of("main", "side.txt").text.contains("+side"));

    repo.write("big.txt", "a line\nanother line\nand a third one\n");
    repo.commit("add big");
    repo.git(&["mv", "big.txt", "über ✓.txt"]);
    repo.git(&["rm", "-q", "a.txt"]);
    let message = "Rename it\n\nWith\ta tab\r\n# and this\n";
    std::fs::write(repo.base.join("message"), message).unwrap();
    let file = repo.base.join("message");
    let file = file.to_string_lossy();
    repo.git(&["commit", "-q", "--cleanup=verbatim", "-F", &file]);
    let info = repo.info_of("main");
    assert_eq!(info.message, "Rename it\n\nWith    a tab\n# and this");
    assert_eq!(info.author, "Test <test@example.com>");
    assert_eq!(info.total_files, 2);
    let renamed = info.files.iter().find(|f| f.kind == ChangeKind::Renamed);
    let renamed = renamed.unwrap();
    assert_eq!(renamed.path, "über ✓.txt");
    assert_eq!(renamed.original.as_deref(), Some("big.txt"));
    let shown = block_on(diff(&repo.path, &info.hash, &renamed.path, Some("big.txt"))).unwrap();
    assert!(shown.text.contains("rename from big.txt"));
}

#[test]
fn names_are_never_patterns_or_options() {
    let repo = Repo::new();
    for name in ["a[1].txt", "a1.txt", "--output=x"] {
        repo.write(name, name);
    }
    repo.commit("first");
    let text = repo.diff_of("HEAD", "a[1].txt").text;
    assert!(text.contains("+a[1].txt") && !text.contains("+a1.txt"));
    assert!(repo
        .diff_of("HEAD", "--output=x")
        .text
        .contains("+--output=x"));
    assert_eq!(repo.diff_of("HEAD", ":(glob)*").text, "");
    for bad in ["", "a\0b"] {
        assert!(block_on(diff(&repo.path, &repo.hash("HEAD"), bad, None)).is_err());
    }
}

/// `git show` runs the text converter, and `log.showSignature` the signature program.
#[test]
fn reading_the_history_runs_nothing() {
    let repo = Repo::new();
    repo.write("a.txt", "one\n");
    repo.commit("first");
    repo.write("a.txt", "two\n");
    repo.commit("second");
    // With a signature, so that git would check it.
    let raw = repo.ask(&["cat-file", "commit", "HEAD"]);
    let (headers, message) = raw.split_once("\n\n").unwrap();
    let signed = format!(
        "{headers}\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n x\n -----END PGP SIGNATURE-----\n\n{message}\n"
    );
    let file = repo.base.join("signed");
    std::fs::write(&file, signed).unwrap();
    let hash = repo.ask(&["hash-object", "-t", "commit", "-w", &file.to_string_lossy()]);
    repo.git(&["update-ref", "refs/heads/main", &hash]);

    for (key, name) in [
        ("diff.external", "external"),
        ("diff.evil.textconv", "textconv"),
        ("diff.evil.command", "command"),
        ("core.fsmonitor", "fsmonitor"),
    ] {
        repo.git(&["config", key, &repo.payload(name)]);
    }
    let gpg = repo.base.join("gpg.sh");
    std::fs::write(&gpg, format!("#!/bin/sh\n{}\n", repo.payload("gpg"))).unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&gpg, std::fs::Permissions::from_mode(0o755)).unwrap();
    }
    repo.git(&[
        "config",
        "gpg.program",
        &gpg.to_string_lossy().replace('\\', "/"),
    ]);
    repo.git(&["config", "log.showSignature", "true"]);
    repo.write(".git/info/attributes", "*.txt diff=evil\n");

    let found = repo.start_of(true);
    assert_eq!(repo.page(&found.start, 0).commits.len(), 2);
    assert_eq!(repo.info_of("HEAD").files.len(), 1);
    assert!(repo.diff_of("HEAD", "a.txt").text.contains("+two"));
    assert_eq!(repo.payloads_run(), Vec::<String>::new());

    // Plain git falls for both kinds.
    repo.ask(&["--no-pager", "show", "HEAD"]);
    let mut run = repo.payloads_run();
    run.sort();
    assert!(run.contains(&"ran-gpg".to_string()), "{run:?}");
    assert!(run.len() > 1, "{run:?}");
}

#[test]
fn lists_the_commits_of_one_file() {
    let repo = Repo::new();
    let of = |path: &str| block_on(of_file(&repo.path, path)).unwrap();
    assert!(of("a.txt").commits.is_empty()); // no commits yet
    repo.write("a[1].txt", "one");
    repo.write("a1.txt", "one");
    repo.commit("both");
    repo.write("a1.txt", "two");
    repo.commit("only a1");
    std::fs::remove_file(repo.path.join("a[1].txt")).unwrap();
    repo.commit("deleted");
    repo.git(&["config", "log.follow", "true"]);
    repo.git(&["config", "log.showSignature", "true"]);
    assert_eq!(subjects(&of("a[1].txt")), ["deleted", "both"]);
    assert_eq!(subjects(&of("a1.txt")), ["only a1", "both"]);
    assert!(of("--all").commits.is_empty());
    assert!(of("nothing").commits.is_empty());
}

#[test]
fn long_diffs_are_cut_off() {
    let repo = Repo::new();
    repo.write("big.txt", &"0123456789\n".repeat(200_000));
    repo.commit("big");
    let found = repo.diff_of("HEAD", "big.txt");
    assert!(found.truncated);
    assert!(found.text.len() as u64 <= MAX_DIFF);
}

#[test]
fn parses_unusual_output() {
    assert_eq!(time_ms("-5"), -5000);
    assert_eq!(time_ms("99999999999999999"), 8_640_000_000_000_000);
    assert_eq!(time_ms("x"), 0);
    let (files, total) = parse_files(b"M\0a\0R090\0old\0new\0X\0b\0T\0c\0D");
    assert_eq!(total, 3);
    assert_eq!(files[1].original.as_deref(), Some("old"));
    assert_eq!(files[2].kind, ChangeKind::TypeChanged);

    let many: String = (0..MAX_REFS + 1)
        .map(|i| format!("\nrefs/heads/b{i}\0\0commit\0h{i}\0\0\0"))
        .collect();
    let found = parse_refs(many.as_bytes(), true);
    assert!(found.incomplete);
    assert_eq!(
        (found.start.len(), found.labels.len()),
        (MAX_REFS, MAX_REFS)
    );
}
