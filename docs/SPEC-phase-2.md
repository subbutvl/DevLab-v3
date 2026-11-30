# Phase 2 Spec — Files and git basics

**Goal:** everyday file edits and git work (status, commit, pull, push) on the author's projects need no other tool. DevLab hands off to an editor or terminal for everything else.

Covers PRD items 2.1–2.13. Read [ARCHITECTURE.md](ARCHITECTURE.md) and [ADR-0007](decisions/0007-security-model.md) first: this is the first phase that changes files and repositories.

## Out of scope for Phase 2
Merging or resolving conflicts, rebasing, stashing, amending, discarding changes, deleting branches, force-pushing, tags, staging parts of a file, a full code editor, search in files, loading images from the web, the AI library, GitHub sign-in.

---

## 1. Safety rules
These apply to every milestone. Each one needs tests that try to break it.

### Files
1. Every path is checked against the scan roots, as in Phase 1. New files are checked through their parent folder.
2. **Nothing inside a `.git` folder or file can be changed**, whatever the case or spelling of its name (`.GIT`, `.git.`, `GIT~1`). A hook or a config value there can run programs.
3. Writes never go through a link. Links are listed but not opened as folders.
4. **Nothing is overwritten by accident:** creating and renaming fail if the name is taken. Saving fails if the file changed since it was opened; the user then chooses to reload it or to overwrite it.
5. Saving writes a temporary file next to the original, then replaces it. Line endings and a BOM are kept.
6. Deleting moves to the OS trash, after a confirmation that lists what goes. If something can't be recycled, for example because it's too big, it fails; it never deletes permanently, and Windows doesn't ask about that either (ADR-0007 §4).
7. The project folder itself and scan roots can't be renamed or deleted here.

### Git
1. Every call goes through `src-tauri/src/git.rs`. **Reading** keeps all Phase 1 protections, also for diffs and history: no external diff programs, text converters, hooks, filters or network access.
2. **Writing can run programs** (hooks, filters, credential helpers, SSH). It only happens when the user asks for it, never in the background.
3. **A repository must be trusted before its first write.** Rust shows a native confirmation that names the repository and says that its hooks and settings can run programs. Rust keeps the list (`trusted-repos.json`); the webview can't change it. Removing trust is in Settings.
4. File and branch names are untrusted. Paths go after `--` and are used literally (`--literal-pathspecs`). Branch names are checked by git and can't start with `-`.
5. Network commands only use `https` and `ssh`, and never prompt. They have a timeout and can be cancelled.
6. **No work is lost:** no force options, no discarding, and pull only fast-forwards. Anything else is handed off (§7).
7. Only one write runs at a time in each repository.

## 2. Files tab (M9, read-only)
- The detail page's **Files** tab: a file tree on the left (280 px) and the preview on the right. The tab and open file are part of the URL, so going back works.
- **Tree:** a folder's contents load when it's opened. Folders come first, then names in natural order. At most 2,000 entries are shown per folder, with a note if there are more.
- **Hidden by default:** build folders, and files ignored by git. "Show ignored files" shows them dimmed. `.git` is never shown. Without a repository or git, only build folders are hidden.
- **Keyboard:** the tree follows the ARIA tree pattern (arrows, Home, End, Enter; typing a name jumps to it).
- **Preview:**
  - Code: read-only, with line numbers and syntax highlighting, up to 1 MB. Highlighting is off above 256 KB.
  - Markdown: rendered as on the Overview tab, or as source. Links to files in the project open them here.
  - Images (PNG, JPEG, GIF, WebP, BMP, ICO, SVG): up to 10 MB, shown only through `<img>` with a `data:` URL. Rust checks the content, not just the name. Scripts in an SVG can't run this way.
  - Anything else (binary, too large, not UTF-8): size and date, with "Open in editor" and "Show in Explorer/Finder".
- File links in READMEs on the Overview tab open in the Files tab. Images in the project are links to their preview.

Details:
- Git decides which files are ignored; tracked files never count as ignored. If git can't say (for example in a submodule), no file is treated as ignored. Build folders are still hidden.
- A build folder is hidden only where one of the project's stacks puts it, so other folders called `build` stay visible.
- Links and git's own files can't be previewed or shown in the file manager.
- Open folders are remembered while the app runs.
- "Refresh" reads the open folders and the open file again.
- "Open in editor" opens the project, not just the file.

## 3. File operations and editor (M10)
- **New file, new folder, rename and delete** are in the tree's menus (⋯ and right-click). They follow the rules in §1.
- **Names:** no separators, control characters or `< > : " | ? *`, no trailing dot or space, and no names reserved by Windows (`CON`, `NUL`, `COM1`…). The same rules apply on macOS, so projects work on both.
- **Editor:** CodeMirror 6 for `.md`, `.json`, `.yaml`, `.yml`, `.toml`, `.txt` and `.env` files (also `.env.*`), up to 1 MB of UTF-8. Other files are read-only, with "Open in editor".
- Markdown has a split view with a live preview.
- Ctrl/Cmd+S saves. A dot marks unsaved changes. Going to another file or page, or closing the window, asks first.
- The README on the Overview tab gets an "Edit" button.
- `.env` contents are never logged, stored in the database or put in error details.

Details:
- **Read-only** files show why: their type, a mix of line endings (saving would change them all), or the read-only setting.
- Markdown opens rendered, with **Rendered**, **Split** and **Source** views. "Edit" on the Overview tab opens the split view. The divider also moves with the arrow keys.
- **If another program changes or deletes the file** while it has unsaved changes, a banner offers to drop them, or to overwrite or create the file. Both ask first, and saving is off until then. Without unsaved changes, the new content shows after a refresh.
- **Tab** leaves the editor, so the keyboard doesn't get stuck. Ctrl/Cmd+S also works outside the editor.
- **F2** renames and **Delete** deletes. New files and folders go into the focused folder, or next to the focused file. A new file opens.
- Links can't be renamed or deleted. Neither can a file or folder with unsaved changes, until they're saved or discarded.
- Deleting a folder first shows how many files and folders it contains, and warns if it contains a git repository.
- On macOS, quitting from the Dock doesn't ask about unsaved changes.

## 4. Git tab: changes (M11)
- **Changed files** are grouped as Conflicts, Staged, Changes and New files. Selecting one shows its diff.
- **Stage and unstage** one file, several or all. A renamed file is staged with both its names.
- **Diff:** read-only and unified, with line numbers, up to 1 MB or 5,000 lines. Larger and binary files say so instead. Images aren't compared.
- **Commit:** a message (required) and an optional description. It commits only what is staged, and hooks and signing run as usual. If a hook fails, its output is shown and the message is kept.
- Committing is disabled, with the reason and a hand-off, when nothing is staged, there are conflicts, a merge or rebase is in progress, or no name and email are set up.
- **The list** holds up to 5,000 changes. If there are more, it says so, and whole groups can't be staged. Repositories inside this one are listed but can't be staged.
- **Keyboard:** arrow keys, Home and End move, Enter shows the diff, and Space stages or unstages (on a heading, the whole group). The focus then goes to the next file of the group, so Space can be pressed again. If it was the group's last file, the focus follows it. Ctrl/Cmd+Enter commits.
- **Refresh:** when the tab opens, when the window gets the focus, after every action, and with a button. A commit also updates the project's status.
- **Trust:** the first action asks (§1.3). If the user cancels, nothing changes and the message is kept.
- A commit message that isn't committed yet is kept for each project until DevLab closes.
- If a filter (such as Git LFS) that Phase 1 turns off when reading would change what gets staged, staging uses the trusted repository's own settings, like a terminal does.

## 5. Remotes and branches (M12)
- **Fetch, pull and push** show their progress and a Cancel button. The time limit is 5 minutes.
  - Pull fast-forwards only. If the branches have diverged, it's handed off.
  - The first push of a branch asks for confirmation and sets `origin` as its upstream. The confirmation names the remote and branch.
  - Credentials never appear in progress, errors or logs.
  - Stopping also stops everything git started. Only the network part of a pull can be cancelled. After a cancelled push, DevLab says that the commits may have arrived.
  - Fetch uses the remote that the branch follows, or else `origin`, or else the only one. It never prunes.
  - Push only goes to a branch with the same name. Otherwise, or with a mirror, a group of remotes or another remote for pushing, it's handed off. If the remote branch was deleted, pushing asks again.
  - Fetch and pull are handed off if the repository's settings would change local branches or tags.
  - Leaving the tab doesn't stop anything, and doesn't hide the progress or an error.
- **Branches:** a list of local and remote branches with a filter. Switch to one, or create one from the current commit. Switching to a remote branch creates a local one that tracks it.
- The list is a dialog like the command palette. Typing filters it, or names a new branch. It shows 100 results, from up to 2,000 branches. A remote branch is left out if there is a local one with its name.
- A new branch can't have the name of a local one in different capitals, because both can be the same file. It can't be `@` either, because git can't switch back to it.
- **Nothing ignored is overwritten:** by default, git would overwrite files such as `.env` when pulling or switching.
- Switching with uncommitted changes asks first and lists them. Git refuses if a file would be overwritten; DevLab shows which and never forces it.

## 6. History (M13)
- A list of commits, 100 at a time: message, author, date, short hash (with a copy button) and a simple branch graph. It shows the current branch, or all branches.
- A commit's details show the full message and its files. Selecting a file shows its read-only diff, with the same limits as §4. Merges are compared with their first parent.
- **Changes** and **History** are two views of the Git tab. The view is part of the address, so going back works.
- "Load more" at the end of the list loads the next 100. New commits never move the pages, and a refresh keeps them. If the start of the history changes, the list begins again.
- A row shows one branch or tag, and how many more there are. The details list all of them. Up to 2,000 branches and tags are used, the newest first.
- **Keyboard:** arrow keys, Home and End move, and Enter shows the details. The details have buttons for the parents.
- The graph shows up to 12 columns. More branches than that share the last one.
- A shallow clone's oldest commit looks like a first commit: all of its files are shown as new.
- The graph is worked out in `src/core/git/` and has unit tests for branches, merges and several roots.

## 7. Hand-off (all milestones)
When DevLab can't finish something, it shows an inline panel that says why, with "Open in editor" or "Open in terminal". This covers conflicts, diverged branches, failed sign-in, a merge or rebase in progress, untrusted repositories, large files and unsupported types. Errors say what failed and what to do next.

## 8. Global hotkey, tray and file watching (M14)
- **Global hotkey:** opens DevLab with its command palette, also when it's in the background. Off by default. The shortcut is chosen in Settings → General, which says if another program already uses it.
- **Tray icon:** recent and pinned projects (a click opens the project's details), "Open DevLab" and "Quit". Off by default. Closing the window hides it only if "Keep running in the tray" is on; unsaved changes still ask first.
- **File watching:** only the project that is open is watched. Changes refresh its files, git status and activity after a short pause. Ignored and build folders don't cause a refresh. If watching fails, the focus refresh from Phase 1 still works.
- **Shortcuts** need at least two of Ctrl, Alt, Shift and Cmd/Win, because other programs can't use them while DevLab runs. With one, that could be Ctrl+C. If a new shortcut doesn't work, the old one stays. If the saved one doesn't work at the start, Settings says so. With keyboard layouts that have AltGr, don't use Ctrl+Alt with a letter.
- **Recording:** Escape, Tab or leaving the button cancels. DevLab's own shortcuts don't react meanwhile.
- **Tray:** up to 5 pinned and 5 recent projects. Turning the icon off also turns off "Keep running in the tray". On Windows, a left click opens DevLab.
- "Quit" always quits. Closing hides the window only if the tray icon exists, and DevLab always starts with a visible window. On Windows, starting it again shows the running window.
- File watching follows "Refresh in the background" in Settings → Activity.
- The shortcut, tray and watcher are used from Rust only. The webview doesn't get their plugins.

## 9. Acceptance criteria
1. Every rule in §1 has tests that try to break it, on Windows and macOS: `.git` spellings, links and junctions, name tricks, files changed by another program, hostile repository settings, and file and branch names that look like options.
2. Status, stage, commit, fetch, pull, push and switching branches work in test repositories with a local remote. No test uses the network or the author's own repositories.
3. Hand-off appears for a conflict, diverged branches, failed sign-in and a merge in progress.
4. A folder of 2,000 files opens in under 1 s, and scrolling stays smooth in the tree, a 5,000-line diff and 1,000 commits.
5. No unsaved change is lost without asking.
6. The new screens are fully usable by keyboard, and axe finds no AA contrast problems in either theme.
7. Lint, typecheck and all tests pass in CI on Windows and macOS.

Some checks can't be automated and still have to be done by hand:
- Answer "Trust this repository?" with both Trust and Cancel.
- Fetch, pull and push with a real server, over HTTPS and SSH, also when sign-in fails.
- Press the global shortcut while another program is in front, and use the tray menu.
- Run the app on macOS. CI builds it and runs the automated tests there, but nobody has used it.

## 10. Milestones
| M | Contents |
|---|---|
| M9 | This spec; read-only Files tab: tree and previews (2.1, 2.2) |
| M10 | File operations, editor, unsaved-change guard (2.3, 2.4) |
| M11 | ADR for git writes, trusted repositories; changes, stage, diff, commit (2.5, 2.6) |
| M12 | Fetch, pull, push, branches (2.7, 2.8) |
| M13 | History and branch graph (2.9) |
| M14 | Global hotkey, tray icon, file watching; acceptance pass (2.11–2.13) |

Hand-off (2.10) is part of every milestone that needs it.
