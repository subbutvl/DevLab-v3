# ADR-0016: Archiving projects

- **Status:** Accepted
- **Date:** 2026-12-05

## Context
Phase 7 lets the user archive a project in three ways: mark it as archived, move it to an archive folder, or zip it and move the zip there. Moving and zipping change where a project's files are, and zipping removes the original folder. Until now, DevLab only moved build folders to the trash (M35).

The archive folder needs to be a place DevLab may write to. ADR-0007 only allows scan roots, added through a native picker in Rust.

## Decision
1. **The archive folder must be inside a scan root.** It's chosen in a native folder picker that Rust opens, and Rust keeps it (`archive.json`), as it does the scan roots. A folder outside every scan root is refused, so the allowlist doesn't grow, and a moved project stays inside a root that DevLab may read. It can't be a scan root itself, and a project can't be archived into a folder inside it. A different drive needs its own scan root first.
2. **Marking** only changes DevLab's database. Nothing on disk changes, so it needs no confirmation, and it can be undone.
3. **Moving renames the folder** into the archive folder. It never copies: if the archive folder is on another drive, moving is refused, and zipping is offered instead. A rename either happens completely or not at all, so a half-moved project can't exist.
4. **Zipping writes a new zip,** checks it, and only then moves the original folder to the trash:
   - The zip gets a name that isn't taken (`name.zip`, `name-2.zip`…), and is created with `create_new`, so nothing is overwritten.
   - **Links are never followed,** as in ADR-0007. A zip can't keep a link, so a project with links outside its build folders is refused, and the confirmation says which ones.
   - **Build folders are left out** unless the user includes them. They can be created again, and they often hold links (pnpm's `node_modules`).
   - **The check** reads the whole zip back: every entry must decompress with the right CRC-32, and its list of files, with their sizes, must match what was zipped. A file that changed while it was zipped (its size or modification time) also stops it.
   - If anything fails, the zip is moved to the trash and the project stays where it was.
   - The original goes to the OS trash, never deleted for good (ADR-0007 §4). Until the trash is emptied, both exist.
5. **Every path is checked again in Rust** right before it's used: the project with `project_dir`, the archive folder inside a scan root and not inside the project. The webview only sends the project and the action.
6. **A confirmation lists exactly what happens:** where the project goes, its size, what's left out and why, and that the original moves to the trash.
7. **New dependency: the `zip` crate,** without its default features, only `deflate-flate2-zlib-rs` (deflate in pure Rust; no encryption, no other formats). It writes and reads zip files without starting another program, so links and paths are handled by DevLab's own checks.

## Consequences
- Restoring is by hand in M38: a moved folder can be moved back, and a zip can be opened with any zip program. "Unarchive" only clears the mark.
- Zipping a large project takes a while, and needs as much free space again as the zip. It reports progress and can be cancelled before the original is touched.
- A project whose folder was zipped stays in DevLab as archived, with where its zip is. Its folder is gone, so actions that need the folder are unavailable for it.
