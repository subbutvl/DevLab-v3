# Architecture Decision Records

Short records of decisions that are costly to reverse. Add a new one (next number) when a decision changes an earlier one or adds a major dependency; mark the old one **Superseded by ADR-XXXX**.

| ADR | Decision | Status |
|---|---|---|
| [0001](0001-tauri-and-react.md) | Tauri 2 desktop shell with a React frontend | Accepted |
| [0002](0002-logic-in-typescript.md) | Domain logic in TypeScript, system access in a small Rust layer | Accepted |
| [0003](0003-system-git-cli.md) | Use the system `git` command, not an embedded library | Accepted |
| [0004](0004-storage-sqlite.md) | SQLite for app data; root allowlist in a Rust-owned file | Accepted |
| [0005](0005-ai-library-git-repo.md) | AI context library is a git repo; kits tracked by default | Accepted |
| [0006](0006-github-first.md) | GitHub only in v1; tokens in the OS keychain | Accepted |
| [0007](0007-security-model.md) | Path allowlist, no general shell, trash-only deletes | Accepted |
| [0008](0008-git-writes.md) | Git writes need a trusted repository | Accepted |
| [0009](0009-library-folder.md) | The library folder and the secret check | Accepted |
| [0010](0010-applying-kits.md) | Where kits may write, and how they are applied | Accepted |
| [0011](0011-running-scaffolding-tools.md) | Running the tools that create projects | Accepted |
| [0012](0012-stack-builder.md) | Choosing a stack: only tested combinations, checked in Rust | Accepted |
| [0013](0013-template-packages.md) | Copying template packages instead of running their tool (Expo) | Accepted |
| [0014](0014-registry-checks.md) | Checking dependencies against package registries, only on click | Accepted |
| [0015](0015-running-project-commands.md) | Running a project's build or test command, only on click in trusted projects | Accepted |
| [0016](0016-archiving-projects.md) | Archiving projects: an archive folder inside a scan root, rename to move, check a zip before trashing | Accepted |

Template:
```md
# ADR-NNNN: Title
- **Status:** Proposed | Accepted | Superseded by ADR-XXXX
- **Date:** YYYY-MM-DD
## Context
## Decision
## Consequences
```
