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
5. **Webview hardening:** strict CSP (no remote scripts), raw HTML disabled in markdown, external links opened through the OS, remote images blocked.
   - **Links:** the webview isn't granted an opener plugin, which could also open files and programs. `link_open` (Rust) accepts only `http` and `https` links without a login (`https://github.com@evil.example` looks like GitHub but isn't). Rendered links have no `href`, so the app itself can't go to the page.
   - **How links open:** through the `open` crate with its `shellexecute-on-windows` feature, which calls Windows directly. Without this feature, the crate starts PowerShell. Never turn on its `insecure` feature (`cmd /c start`).
   - **Images are never loaded;** each one becomes a link, to the web or to its preview. Loading them would need `https:` in the CSP's `img-src`, and a compromised webview could then silently send out the contents of files it can read. `link_open` can also pass data out, but only by visibly opening the browser. A "Load images" button needs a safer design first.
6. **Secrets** only in the OS keychain, used only from Rust ([ADR-0006](0006-github-first.md)). A secret scan runs before content is promoted into the library.
7. **Custom launch commands** (user-defined editors and terminals) are stored as a program plus a list of arguments. `{path}` is replaced inside one argument, never pasted into a shell string.
   - **Rust owns the list** (`apps.json`), as it does the scan roots. The program is chosen in a native file picker, and the user confirms the exact command in a native dialog. The webview can do neither; otherwise, a compromised webview could run any program.
   - Each of these is refused when a program is added and again at every launch: scripts and shortcuts (on Windows, anything but an `.exe`), programs inside a scan root (anything that changes a project, such as `git pull`, could replace them), programs whose path now leads somewhere else, and shells that use `{path}`.
   - Names and arguments can't contain invisible or control characters, which could disguise the command in the confirmation.
8. **A folder name is untrusted input, even as a separate argument.** Windows Terminal starts a new command at every `;`: opening a folder named `x;choice` with `wt -d <path>` ran `choice.exe` (tested 2026-11-30). `cmd` does similar things with `&` and `%`. Terminals therefore start *in* the folder and never get its path (custom terminal programs that aren't shells may use `{path}`). Editors are started through their real program, never a `.cmd` or `.bat` file.

9. **Files inside a project** (Phase 2) come from the webview as a project plus a relative path. `files::in_project` checks every one:
   - It refuses `..`, absolute paths, drives and alternate streams.
   - It refuses links, even if they lead to a place inside the project: what DevLab shows must be what is really there.
   - It refuses **`.git` in every spelling** a file system could accept (`.GIT`, `.git.`, `GIT~1`, invisible characters). It holds credentials, and settings there can run programs. `fs_read_text` refuses it too.
   - **Image previews** are the only images shown. Rust checks their content, and they only appear in an `<img>` with a `data:` URL, where scripts in an SVG can't run.

## Consequences
- Some convenience is lost (e.g. you can't open an arbitrary path typed into a box without adding its root first). This is intended.
- Rust tests must cover escape attempts: `..`, symlinks and junctions out of a root, UNC paths, case differences on Windows and macOS.
