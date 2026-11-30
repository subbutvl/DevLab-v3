use super::*;
use crate::git::tests::Repo;
use tauri::async_runtime::block_on;

const URL: &str = "https://example.com/me/library.git";
const OTHER: &str = "git@example.com:me/other.git";

fn set_url(repo: &Repo, url: &str) -> AppResult<()> {
    block_on(set(&Trusted::for_test(&repo.path), url))
}

fn urls(repo: &Repo) -> String {
    let config = block_on(refs::read_config(&repo.path)).unwrap();
    config
        .all("remote.origin.url")
        .collect::<Vec<_>>()
        .join(",")
}

fn new_repo() -> Repo {
    let repo = Repo::new();
    repo.write("a.txt", "one\n");
    repo.commit("first");
    repo
}

#[test]
fn accepts_plain_addresses() {
    for url in [
        URL,
        OTHER,
        "https://example.com:8443/me/library",
        "ssh://git@example.com:2222/me/library.git",
        "ssh://example.com/me/library.git",
        "example.com:library.git",
        "git@example.com:/srv/library.git",
        "https://example.com/me/%C3%BCber.git",
    ] {
        assert!(check_url(url).is_ok(), "{url}");
    }
}

#[test]
fn refuses_other_programs_folders_passwords_and_tricks() {
    for url in [
        "",
        "library",
        "https://",
        "https://example.com",
        "https://example.com/",
        // Not https or SSH. `ext` runs a program.
        "http://example.com/me/library.git",
        "git://example.com/me/library.git",
        "HTTPS://example.com/me/library.git",
        "file:///srv/library.git",
        "ext::sh -c whoami",
        "ext::whoami",
        "fd::17/foo",
        "ext://example.com/x",
        // Folders, also on a network.
        "/srv/library.git",
        "../library.git",
        "C:/library.git",
        "C:\\library.git",
        "\\\\server\\share",
        "//server/share",
        // Options, for git and for ssh.
        "--upload-pack=whoami",
        "-oProxyCommand=whoami:x",
        "git@-oProxyCommand=whoami:x",
        "-git@example.com:x",
        "ssh://-oProxyCommand=whoami/x",
        "ssh://git@-host/x",
        "example.com:-x",
        // Names, passwords and tokens.
        "https://me@example.com/me/library.git",
        "https://me:password@example.com/me/library.git",
        "https://me:pass/word@example.com/me/library.git",
        "https://example.com/me/library.git?token=abc",
        "https://example.com/me/library.git#abc",
        "ssh://me:password@example.com/me/library.git",
        "me:password@example.com:me/library.git",
        // Ports.
        "https://example.com:0/x",
        "https://example.com:99999/x",
        "https://example.com:/x",
        "https://example.com:+80/x",
        // What could disguise it.
        " https://example.com/x",
        "https://example.com/x\n",
        "https://example.com/x y",
        "https://example.com/\u{202e}x",
        "https://ex\u{430}mple.com/x",
        "https://example.com\\@other.com/x",
        "https://[::1]/x",
    ] {
        let error = check_url(url).expect_err(url);
        assert_eq!(error.code, ErrorCode::InvalidInput, "{url}");
        // It can contain a password.
        assert!(error.detail.is_none());
    }
    assert!(check_url(&format!("https://example.com/{}", "a".repeat(600))).is_err());
}

#[test]
fn adds_a_remote_and_replaces_it_until_its_used() {
    let repo = new_repo();
    let expected = |url: Option<&str>| RemoteState {
        url: url.map(str::to_string),
        problem: None,
    };
    assert_eq!(block_on(state(&repo.path)).unwrap(), expected(None));
    set_url(&repo, URL).unwrap();
    assert_eq!(urls(&repo), URL);
    assert_eq!(block_on(state(&repo.path)).unwrap(), expected(Some(URL)));
    set_url(&repo, OTHER).unwrap();
    assert_eq!(urls(&repo), OTHER);

    // The normal first push still has to be confirmed, with the address.
    let refs = block_on(refs::read(&repo.path)).unwrap();
    let target = refs.push_to.unwrap();
    assert!(target.first);
    assert_eq!(target.urls, [OTHER]);
    assert_eq!(refs.fetch_problem, None);

    // From here on, git knows a branch of the old address.
    repo.git(&["update-ref", "refs/remotes/origin/main", "HEAD"]);
    assert!(block_on(state(&repo.path)).unwrap().problem.is_some());
    assert_eq!(set_url(&repo, URL).unwrap_err().code, ErrorCode::Conflict);
    assert_eq!(urls(&repo), OTHER);
}

#[test]
fn works_before_the_first_commit() {
    let repo = Repo::new();
    set_url(&repo, URL).unwrap();
    assert_eq!(urls(&repo), URL);
}

#[test]
fn refuses_when_other_settings_would_still_apply() {
    for settings in [
        &["remote.other.url", URL][..],
        &["remote.origin.pushurl", OTHER],
        &["remote.origin.mirror", "true"],
        &["remote.origin.fetch", "+refs/heads/*:refs/heads/*"],
        &["remote.origin.proxy", "http://example.com"],
        &["remote.origin.uploadpack", "whoami"],
        &["branch.main.remote", "origin"],
        &["branch.main.pushremote", "origin"],
    ] {
        for with_url in [false, true] {
            let repo = new_repo();
            if with_url {
                repo.git(&["config", "remote.origin.url", OTHER]);
            }
            repo.git(&["config", settings[0], settings[1]]);
            let before = urls(&repo);
            let error = set_url(&repo, "https://example.com/new.git").expect_err(settings[0]);
            assert_eq!(error.code, ErrorCode::Conflict, "{settings:?}");
            assert_eq!(urls(&repo), before, "{settings:?}");
        }
    }
    // Two addresses: pushing would use both.
    let repo = new_repo();
    repo.git(&["config", "--add", "remote.origin.url", URL]);
    repo.git(&["config", "--add", "remote.origin.url", OTHER]);
    assert!(set_url(&repo, "https://example.com/new.git").is_err());
}

#[test]
fn never_shows_saved_credentials() {
    let repo = new_repo();
    let url = ["https://me:", "hidden", "@example.com/x.git"].concat();
    repo.git(&["config", "remote.origin.url", &url]);
    let state = block_on(state(&repo.path)).unwrap();
    assert_eq!(state.url.as_deref(), Some("https://example.com/x.git"));
}

#[test]
fn the_question_starts_with_the_address() {
    assert!(confirmation(URL).starts_with(&format!("{URL}\n\n")));
}
