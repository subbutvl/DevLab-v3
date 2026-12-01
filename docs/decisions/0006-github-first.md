# ADR-0006: GitHub is the only host in v1; tokens live in the OS keychain

- **Status:** Accepted (implementation in Phase 6, which was Phase 5 until 2026-12-01)
- **Date:** 2026-11-29

## Context
PR history, repo creation and push-on-create need a git hosting API. Candidates: GitHub, GitLab, Azure DevOps, Bitbucket.

## Decision
- **GitHub only** for v1 and Phase 6. Hosts are hidden behind a `GitHost` interface so GitLab and Azure DevOps can be added in Phase 8.
- **Sign-in:** GitHub OAuth device flow (needs a registered OAuth App client ID), or a personal access token pasted by the user.
- **Token storage:** the OS keychain (`keyring` crate: Windows Credential Manager / macOS Keychain). Never in SQLite, files or the webview.
- **API calls are made from Rust** (`reqwest`). The webview calls specific commands (`github_list_prs`, `github_create_repo`…) and never sees the token.
- Git push and pull still use the system git and its credentials ([ADR-0003](0003-system-git-cli.md)); the API token is only for API calls.

## Consequences
- Azure DevOps users (common for .NET) wait until Phase 8.
- A GitHub OAuth App must be registered before device-flow sign-in works; personal tokens work without it.
