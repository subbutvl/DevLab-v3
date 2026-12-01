# ADR-0005: The AI context library is a git repo; kits are tracked by default

- **Status:** Accepted
- **Date:** 2026-11-29

## Context
DevLab will store reusable AI rules, spec templates, design systems, prompts, agent definitions and MCP configs, and apply them to projects. Two questions:
1. Where does the library live?
2. When an item is applied to a project, is it a one-off copy, or does the project stay linked to the library?

## Decision
1. **The library is a folder that is also a git repo** (`devlab-library/`, layout in ARCHITECTURE.md).
   - Git provides version history, diffs and rollback.
   - Adding a remote gives sync across machines and team sharing.
   - Library item versions are git commit SHAs.
2. **Applying a kit tracks by default.**
   - The project gets `.devlab/kit.json`, recording each file's library item, source commit and content hash at apply time.
   - The user can choose **copy** mode (no manifest entry) or **detach** a tracked file later.
3. **Drift is computed from three hashes** (applied, current local, current library rendered for the project), giving `in-sync`, `update-available`, `local-changes` or `diverged`.

## Consequences
- The manifest is a small, readable file in each project; deleting it simply stops tracking.
- Placeholders (`{{project.name}}`…) are rendered before hashing, so per-project values don't count as drift.
- Pushing local changes back to the library is Phase 6; Phase 3 only offers "update from library".
- A secret scan runs before anything is promoted into the library, because the library may be shared.
