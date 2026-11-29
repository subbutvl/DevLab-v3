# ADR-0004: SQLite for app data; root allowlist in a Rust-owned file

- **Status:** Accepted
- **Date:** 2026-11-29

## Context
The prototype stored everything in JSON files, cached in memory, and rewrote whole files on every change. DevLab will hold 1,000+ projects, per-project metadata (tags, notes, pins), workspaces, settings and a library index, and will need migrations as the schema changes.

## Decision
- **SQLite** through `tauri-plugin-sql`, file `devlab.db` in the OS app data folder.
  - Accessed only through repositories in `src/db/`.
  - Versioned migrations run at startup; the `schema_migrations` table records them.
- **The scan-root allowlist** is **not** stored in SQLite. Rust owns it in `roots.json` (app data folder), because it's security-critical and the webview must not be able to edit it ([ADR-0007](0007-security-model.md)). SQLite stores root metadata (depth, last scanned) keyed by root id.
- **Files written into projects** (the `.devlab/kit.json` manifest, Phase 3) are the source of truth for kit state; SQLite only caches it.

## Consequences
- Fast queries, transactions and safe concurrent writes.
- Two stores to keep consistent: on startup, roots in SQLite that are missing from `roots.json` are dropped.
- Backup and reset are simple: the data folder holds everything.
