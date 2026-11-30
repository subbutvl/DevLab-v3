# ADR-0009: The library folder and the secret check

- **Status:** Accepted
- **Date:** 2026-11-30

## Context
The AI context library is a folder that is also a git repository ([ADR-0005](0005-ai-library-git-repo.md)). DevLab writes to it, may share it through a remote, and will copy its files into projects (kits, M19). That raises four questions: which folder it can be, what can be written there, how secrets are kept out of it, and what happens if it comes from someone else.

## Decision
1. **The user chooses the folder in a native dialog from Rust.** Rust keeps its path (`library.json` in the app data folder), and checks the folder again for every command. The webview can't choose a folder. It only sends paths below `items/`.
2. **The library and the scan roots can't overlap,** in either direction. In a scan root, the library would be a project: its files would be found again as copies, and the Files tab could change them without the rules below. Adding a scan root checks this too. The library also can't be a whole drive, overlap DevLab's own data, or be created inside another repository.
3. **Creating** needs an empty folder. DevLab runs `git init` there without hooks or templates (`--template=`), because a template can add hooks, which are programs. `library.json` is written last, so a half-created folder isn't a library. `.gitattributes` keeps line endings the same on every computer.
   - **Opening** needs a valid `library.json` and a real `.git` folder. Nothing runs, and nothing is changed.
4. **Only text and settings files can be written:** `.md`, `.markdown`, `.mdc`, `.txt`, `.json`, `.yaml`, `.yml`, `.toml`, `.cursorrules` and `.windsurfrules`, up to 1 MB. No scripts and no `.env` files: kits copy these files into projects, so this also limits what a compromised webview could put there. Other files in a library are listed but not changed.
5. **Nothing is overwritten by accident.**
   - Each item has its own folder, `items/<type>/<name>/`. A new one is put together in a temporary folder, then renamed. If the name is taken, nothing is written. Another program could still take the name in the same instant. A folder with files in it is never replaced, but on macOS, an empty one could be.
   - Saving compares versions, as in the Files tab. Items are only deleted to the trash, after a confirmation.
6. **The secret check** (`core/library/secrets.ts`) looks for common key formats, private keys, passwords in URLs, sign-in headers, and values whose name says that they are secret.
   - It checks **exactly what will be saved:** the text and the item's details, also when an item is edited. A finding stops it, until the secret is removed or the user confirms that it isn't one. Any change after that needs a new confirmation.
   - A finding only shows its line, its kind, its length, and at most 4 characters or a fifth of the secret. Findings aren't stored or logged.
   - It's in TypeScript, like the other rules, so Rust doesn't repeat it. It protects against mistakes, not against a compromised webview.
   - **It can't find everything,** such as short passwords or a random key with nothing next to it. So DevLab says that it found no known secrets, never that a text is safe.
7. **A library is untrusted.** Its files can come from anyone, so they are read like project files: never through links, never in `.git`, and with the same limits. Item details are checked, and an item that isn't valid is listed with its problem. Reading its history runs nothing from the repository (ADR-0008).
8. **M17 doesn't commit.** Files are only written to the folder. Commits, the remote and the trust that they need (ADR-0008) are part of M18.

9. **Syncing (M18)** uses the commands of the Git tab, with all the rules of ADR-0008. The webview names the library `library` and never sends its path. Project paths are absolute, so this can't be one. Only git, opening a file to read it, and opening an editor or terminal accept this name. Commands that write project files refuse it.
10. **The remote is confirmed in a native dialog** that shows the address. Otherwise, a compromised webview could choose a remote and push the library to it. It also needs trust, and nothing is sent when it's set.
    - Only `https` and SSH addresses with plain characters are allowed: no programs (`ext::`), folders, passwords, tokens or options.
    - It can only be set if there is no remote, or changed if `origin` was never used and has no other settings. Otherwise, what git knows about the old remote would stay, and the first push to the new one wouldn't ask. It's then changed in a terminal.
11. **What a commit adds is checked for secrets too,** because files can be changed outside DevLab. The check reads the staged diffs and the message. Files that aren't text, are too large, or come after the first 500 are listed as not fully checked. If there are findings or such files, the user has to confirm. Right before the commit, it's all checked again, and if anything changed, DevLab asks again. If the check fails, nothing is committed.

## Consequences
- If a scan root covers most of a drive, the library has to be somewhere else, such as the Documents folder. DevLab says so.
- Skills with scripts can't be added. Each item that DevLab adds has one file, but items with several files can be read.
- Secrets that are already in an opened library, or in its history, aren't found. Neither are those in commits made outside DevLab, so pushing can send them.
- A hook can change what is committed after the check, and another program can stage something in the moment before the commit.
- The Sync view shows what changed in MCP settings without a "Show" button, like the Git tab. Nothing is shown until a file or commit is chosen.
- DevLab doesn't clone. To use a library from a remote, clone it in a terminal and open it. A new library can't be joined with a remote that already has commits.
- False alarms are possible. In a test with 48 tricky normal lines there was one, and none in DevLab's own documents.
- The line endings and the BOM of an added file aren't kept. They don't count as differences anyway (SPEC-phase-3 §3).
