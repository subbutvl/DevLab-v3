# ADR-0003: Use the system `git` command, not an embedded git library

- **Status:** Accepted
- **Date:** 2026-11-29

## Context
DevLab needs read and write git operations: status, stage, commit, pull, push, branches, log, diff. The options are running the user's installed `git`, or embedding a library (libgit2 via `git2`, or `gitoxide`).

## Decision
Run the **system `git`** from Rust: `git -C <path> <args…>`.
- Arguments are passed as an array, never through a shell.
- Environment: `GIT_TERMINAL_PROMPT=0`, `GCM_INTERACTIVE=never`; a timeout on every call; cancellable.
- Output is parsed from machine-readable formats (`--porcelain=v2`, custom `--format` strings with separators).

## Why
- Uses the user's existing credentials (Git Credential Manager, SSH agent, keychain), hooks, config, LFS and signing setup with no extra work.
- Behavior matches what the user sees in a terminal.
- Libraries differ on authentication, hooks and newer features, and add binary size.

## Consequences
- `git` must be installed. It is detected at startup, and git features turn off with a clear banner if it's missing.
- Process start cost (~10–30 ms per call). Fine for interactive use; the background refresh caps concurrency at 8. If status across hundreds of repos becomes slow, a read-only library for status only can be reconsidered.
- Interactive situations (conflicts, credential prompts) are not handled inside DevLab; they hand off to the terminal or editor.
