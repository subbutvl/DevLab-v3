# ADR-0007: Security model — path allowlist, no general shell, trash-only deletes

- **Status:** Accepted
- **Date:** 2026-11-29

## Context
The V2 prototype exposed an HTTP API with open CORS that would open, launch or `rm -rf` any path it received. Any web page the user visited could have called it. DevLab reads and changes files across the disk, runs git and launches programs, so it needs a clear safety boundary.

## Decision
1. **Allowlist owned by Rust.** Roots are added only by `roots_add()`, which opens the native folder picker from Rust. The webview cannot add a root programmatically. Stored in `roots.json`.
2. **Containment check on every path:** canonicalize (resolving `..` and symlinks), then require the path to be inside an allowed root. Otherwise `NOT_ALLOWED`. The library folder has its own commands with the same checks. Git and a few others also accept it, but only by a fixed name ([ADR-0009](0009-library-folder.md) §9).
3. **No general shell or file access for the webview.** The Tauri `shell` and `fs` plugins are not granted to the frontend. Only DevLab's specific commands run fixed programs (`git`, configured editor and terminal launchers, scaffolding CLIs in Phase 4), with argument arrays and no shell interpolation.
4. **No permanent deletes.** File and folder deletes go to the OS trash. Bulk operations need a preview and confirmation in the UI, and Rust re-checks the limits (count and containment).
   - **On Windows, asking for the Recycle Bin isn't enough.** This is what `IFileOperation` does with an item that can't be recycled. It was tested on Windows 11 on 2026-11-30, with a 4 TB sparse file and nobody able to answer a dialog:

     | Flags | File | Folder |
     |---|---|---|
     | With `FOF_WANTNUKEWARNING` (as in the `trash` crate), even with `FOF_NO_UI` | Asks whether to delete it for good | The same |
     | Without it | **Erased without asking, and reported as a success** | Our refusal before the first item keeps everything |

   - After "Yes" in that dialog, the `trash` crate reports the same success as for a recycled item, so DevLab would say that the item is in the Recycle Bin. **Don't use that crate on Windows.**
   - `src-tauri/src/trash/` doesn't use the warning flag, so there's no dialog. For **folders**, it refuses every permanent delete (`PreDeleteItem` without `TSF_DELETE_RECYCLE_IF_POSSIBLE`). For **files**, that flag is set even when Windows then erases the file. So a file gets a second name (a hard link) until Windows reports the new item in the Recycle Bin (`PostDeleteItem`). Otherwise, the second name brings the file back. Where hard links don't work, files can't be deleted in DevLab.
   - This needs `unsafe` code, so `unsafe_code` is `deny` instead of `forbid`. Only `trash/windows.rs` may have an exception.
   - On macOS, the `trash` crate uses `NsFileManager`, which never deletes for good. Its default (`Finder`) would put the file name into an AppleScript.
   - CI also tests this with the Recycle Bin turned off. **When testing deletes by hand, look for dialogs:** an answered one looks like a silent delete.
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
   - **Changes** (`file_edits.rs`) use the same check. They also never change the project folder itself, or anything that is or contains a scan root.
     - **Only text and settings files** can be saved (`.md`, `.json`, `.yaml`, `.toml`, `.txt`, `.env`…), not scripts or code. New files are empty.
     - **Nothing is overwritten by accident.** Saving compares a version (a hash of the content), and creating uses `create_new`. Renaming checks first. If another program takes the name in the same instant, it can still be overwritten, because not every file system can check and rename in one step.
     - Saving also has a very short gap between checking the version and replacing the file.
   - **Image previews** are the only images shown. Rust checks their content, and they only appear in an `<img>` with a `data:` URL, where scripts in an SVG can't run.

## Consequences
- Some convenience is lost (e.g. you can't open an arbitrary path typed into a box without adding its root first). This is intended.
- Rust tests must cover escape attempts: `..`, symlinks and junctions out of a root, UNC paths, case differences on Windows and macOS.
