# ADR-0007: Security model — path allowlist, no general shell, trash-only deletes

- **Status:** Accepted
- **Date:** 2026-11-29

## Context
The V2 prototype exposed an HTTP API with open CORS that would open, launch or `rm -rf` any path it received. Any web page the user visited could have called it. DevLab reads and changes files across the disk, runs git and launches programs, so it needs a clear safety boundary.

## Decision
1. **Allowlist owned by Rust.** Roots are added only by `roots_add()`, which opens the native folder picker from Rust. The webview cannot add a root programmatically. Stored in `roots.json`.
2. **Containment check on every path:** canonicalize (resolving `..` and symlinks), then require the path to be inside an allowed root or the library folder. Otherwise `NOT_ALLOWED`.
3. **No general shell or file access for the webview.** The Tauri `shell` and `fs` plugins are not granted to the frontend. Only DevLab's specific commands run fixed programs (`git`, configured editor and terminal launchers, scaffolding CLIs in Phase 4), with argument arrays and no shell interpolation.
4. **No permanent deletes.** File and folder deletes go to the OS trash. Bulk operations need a preview and confirmation in the UI, and Rust re-checks the limits (count and containment).
5. **Webview hardening:** strict CSP (no remote scripts), raw HTML disabled in markdown, external links opened through the OS, remote images blocked by default.
6. **Secrets** only in the OS keychain, used only from Rust ([ADR-0006](0006-github-first.md)). A secret scan runs before content is promoted into the library.
7. **Custom launch commands** (user-defined editors and terminals) are split into program + arguments when saved; `{path}` is replaced as a single argument, never pasted into a shell string.

## Consequences
- Some convenience is lost (e.g. you can't open an arbitrary path typed into a box without adding its root first). This is intended.
- Rust tests must cover escape attempts: `..`, symlinks and junctions out of a root, UNC paths, case differences on Windows and macOS.
