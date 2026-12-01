# ADR-0008: Git writes need a trusted repository

- **Status:** Accepted
- **Date:** 2026-11-30

## Context
Until now, DevLab only read repositories, with everything turned off that could run a program ([ARCHITECTURE.md](../ARCHITECTURE.md) → Git integration). Writing can't work that way:

- **Filters decide what is stored.** With a repository's `clean` filter turned off, `git add` stored `hello` instead of `HELLO` (tested with git 2.56.1). With Git LFS set up in the repository, that would be whole large files.
- **Hooks are part of the work.** People expect their `pre-commit` checks to run. `git add` can run a hook too (`post-index-change`).

But hooks and filters can do anything the user can do, and a repository may come from anywhere, such as a downloaded archive that includes `.git`.

## Decision
1. **Reading never changes:** it runs nothing from the repository, trusted or not. Diffs need both `--no-ext-diff` and `--no-textconv`, because a repository can choose a program in either way.
2. **Writing needs trust.** Before the first write, Rust asks in a **native dialog** that shows the folder and says that git can run programs. Rust keeps the list in `trusted-repos.json`. The webview can ask for the dialog and remove repositories, but it can't add one.
3. **The compiler enforces this.** Every function that writes needs a `Trusted` value, and only `TrustedRepos::check` creates one (besides tests).
4. **Trust is for one exact folder,** not for the repositories in or around it. It stays until it's removed in Settings → Git or everything is reset, **even if another repository takes that folder's place**. "Locate…" changes the folder, so DevLab asks again.
5. **Trusted writes work like in a terminal:** hooks, filters and signing run. Hooks also get the normal language and network access. DevLab still drops inherited `GIT_*` variables, turns off `core.fsmonitor`, never prompts, never opens an editor, and never makes up a name and email.
6. **Writes only happen when the user asks,** never in the background. Only one runs at a time in each repository, and each has a time limit.
7. **Only what was chosen changes.**
   - Paths go through stdin with `--literal-pathspecs`: as a pattern, `a[1].txt` would also stage `a1.txt`.
   - Right before a write, each path must still be a change of the right kind. Otherwise, nothing happens. This also refuses folders and files without changes.
   - `git reset` unstages, because `git restore --staged` fails before the first commit. The files themselves don't change.
8. **No work is lost.** There are no force options, and nothing discards changes. Conflicts can't be staged, because that would mark them as resolved. DevLab doesn't commit during a merge, rebase, cherry-pick or revert. Those are handed off.
9. **The output of a failed command** is shown without control characters or credentials, and only its last 8,000 characters. Removing credentials works best for URLs: a hook could still print a secret in another form. The output isn't stored.
10. **Git's defaults and settings can't lose work either.** These were all tested with git 2.56.1:

    | What git can do | What DevLab does |
    |---|---|
    | Pulling and switching overwrite ignored files, such as `.env` (the default) | `--no-overwrite-ignore` |
    | `merge.autoStash` and `mergeOptions` make a pull stash changes, leave conflict markers, or squash | `--ff-only --no-autostash --no-squash` |
    | `remote.*.fetch` makes a fetch replace local branches, with their commits | Refuses to fetch or pull unless every target is in `refs/remotes/` |
    | `fetch.pruneTags` deletes tags that only exist here | `--no-prune --no-prune-tags` |
    | With `push.default=upstream`, a branch made from `origin/main` is pushed **to `main`** | Only pushes to the same name, with an explicit refspec and never with force |
    | `push.followTags` and submodule settings push more than the branch | Turned off |
    | Mirrors, groups of remotes, and a different remote for pushing | Refuses |

11. **Stopping a write stops everything git started.** Stopping only `git.exe` let a cancelled push go through ([ARCHITECTURE.md](../ARCHITECTURE.md) → Stopping git). The `process-wrap` crate does this without `unsafe` code in DevLab.
12. **Updating files can't be cancelled,** because stopping halfway would leave a mix of two versions. Only the network part of a pull can be.

13. **`git init` needs no trust** (M25), because there are no hooks, filters or settings of the repository yet. It uses no templates, stages nothing and changes no file of the project. The user confirms it first. It's only for a folder in a scan root that isn't a scan root itself, doesn't contain one and isn't in a repository. Everything after that needs trust, as always.

## Consequences
- The question is asked once for each repository, so people may stop reading it. It therefore only appears when they try to change something.
- **Trust doesn't notice later changes.** After a pull, a hook folder inside the repository (such as `.husky/`) can contain different programs. Git in a terminal works the same way.
- If a repository has filters in its own settings, some unchanged files can show as changed, because reading turns the filters off. Staging them still stores the right content.
- Another program can change a file between the check and the write. Git then stages the new content, like in a terminal.
- If a hook takes longer than 10 minutes, DevLab stops git and everything it started. Only programs that left git's process group or job can keep running.
- **A cancelled push may already have arrived.** DevLab says so, and that fetching shows it.
- Sign-in has to work without questions, for example with a saved password or an SSH agent. Otherwise it fails, and is handed off. An unknown SSH server also has to be accepted in a terminal first.
- Branches and tags that were deleted on the remote stay in the list, because DevLab never prunes.
- On macOS, apps that aren't started from a terminal have a shorter `PATH`. Hooks may then not find tools such as Node.js. The error is shown, with "Open in terminal".
