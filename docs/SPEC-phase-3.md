# Phase 3 Spec — AI context library

**Goal:** collect the AI rules, prompts and templates that are spread over many projects into one library, apply them to projects as kits, and see when a project and the library differ.

Covers PRD items 3.1–3.12. Read [ADR-0005](decisions/0005-ai-library-git-repo.md), [ADR-0007](decisions/0007-security-model.md), [ADR-0008](decisions/0008-git-writes.md), [ADR-0009](decisions/0009-library-folder.md) and [ADR-0010](decisions/0010-applying-kits.md) first. Each section was completed at the start of its milestone.

## Out of scope for Phase 3
GitHub sign-in, creating remote repositories, pushing project changes back to the library, converting rules between formats (all Phase 5), creating projects from templates (Phase 4), running or checking agents, skills or MCP servers, and AI-written content.

---

## 1. Safety rules
These apply to every milestone. Each one needs tests that try to break it.

1. **AI files are untrusted text.** DevLab shows and copies them, but never runs them, follows their instructions, starts an MCP server or loads what they link to.
2. **Finding and comparing only read.** They use the same path checks as the rest of DevLab: only inside the scan roots, never through links, and never in `.git`.
3. **Contents are never logged or put in error details.** What is found stays in memory, not in the database. MCP settings often contain keys, so their preview is hidden until the user asks for it.
4. **The library is one folder that the user chooses** in a native dialog from Rust. Rust keeps its path, and the webview can't choose another one. It isn't a scan root, and can't be inside a project or the other way around.
5. **Secrets are checked before anything is added to the library,** because it may be shared. The check runs on exactly the text that is saved. A finding stops it, until the user removes the secret or confirms that it isn't one. A finding is never shown in full.
6. **Nothing is overwritten without a preview and a confirmation** that lists every file. Applying and updating check again right before they write. If a file changed since the preview, nothing is written to it.
7. **Kits and manifests are untrusted too:** they can come from a shared library or a downloaded project. Every target path goes through `files::in_project`, so it can't leave the project, go through a link, or be in `.git`. Placeholders are replaced once, as plain text, and can't appear in paths.
8. **Changing the library's repository follows ADR-0008:** it needs trust, and the same rules for git apply. DevLab never commits in the projects that kits are applied to.

## 2. Finding AI context (M15, read-only)
- **Library** in the sidebar opens a page that lists the AI context files of all projects. "Go to Library" in the command palette opens it too.
- **Types:** `rules`, `spec-template`, `design-system`, `prompt`, `agent`, `mcp-config` and `other`. The patterns decide the type, and the first one that fits counts. `other` is only for items added to the library.

| Files | Type |
|---|---|
| `CLAUDE.md`, `AGENTS.md`, `GEMINI.md` (up to 3 folders deep, for monorepos), `.claude/CLAUDE.md` | rules |
| `.cursorrules`, `.windsurfrules`, `.cursor/rules/**/*.mdc`, `.github/copilot-instructions.md`, `.github/instructions/**/*.md` | rules |
| `.claude/agents/**` | agent |
| `.claude/commands/**`, `.claude/skills/**` | prompt |
| `.mcp.json` | mcp-config |
| `design-system.md` (up to 3 folders deep) | design-system |
| `docs/specs/**`, `PRD.md`, `SPEC*.md` | spec-template |

- Names ignore case. `*` is any part of one name, and `**` is any number of folders.
- The patterns are in `src/core/context/`. Rust (`context.rs`) checks them, walks each project and says which pattern each file fits.
- **Skipped folders:** build folders, the user's ignore patterns and links, and for names that are searched in every folder, also hidden ones. In a fixed folder such as `.claude/skills/`, the first level isn't skipped, because a skill can be called `build`. Anything deeper is, such as `.claude/skills/pdf/node_modules/`.
- **Limits for each project:** 500 files, 5,000 folders, 8 levels and 5 seconds. Files near the top come first. If a limit is reached, the page names the project.
- **Projects inside other projects:** each file is only listed in the innermost one.
- Up to 8 projects are read at a time. Projects that can't be read are skipped, and the page says which and why. Projects without a scan root or a folder are left out.
- **The list** shows the type, name, folder, project, size and date. It can be searched by path and project, and filtered by type. It's a grid with one row in the tab order: the arrow keys, Home and End move, and Enter shows the preview.
- **The preview** is read-only, with the same limits as the Files tab. "Open in Files" opens the file in its project. MCP settings are only read after "Show".
- The list is read again after 5 minutes when the page is opened, when the projects or ignore patterns change, and with Refresh.

## 3. Comparing (M16, read-only)
- **Compare** is a second view of the Library page. It's part of the address, so going back works.
- **Same content:** line endings, a BOM, spaces at the end of lines and empty lines at the end don't count.
- **Similar:** the lines in both files are at least 80% of all the different lines in either. Blank lines, indentation, order and repeated lines don't count. Only files of the same type can match.
- **Groups:** the versions are sorted by their number of files. Each one joins the most similar main version before it, or becomes a main version itself. So every file is similar to its main version, and small changes can't add up to a group of very different files.
- **The list** shows each group with its main version first, then the same files, then the most similar ones. Each file shows how it compares with the main version. Different texts never show 100%: with the same lines in another order, it says "Other order". Groups with the most files come first.
- **Side by side:** a file is compared with the main version of its group. Any file can be kept on the left and compared with the others, also from other groups. Changed lines are next to each other, with `-` and `+`, and long lines wrap. With more than 2,000 differences, the part that differs isn't lined up, and the view says so.
- **Not compared,** with their number shown: MCP settings (never read here, §1.3), files over 256 KB, what would take the total over 64 MB, empty files, files that aren't text, and files that can't be read.
- It shows its progress, pauses often so that the page doesn't freeze, and stops when the page is left. A new search compares the files again. Contents only stay in memory while it runs.
- The keyboard works as in the list of files. Headings are skipped.

## 4. The library (M17)
[ADR-0009](decisions/0009-library-folder.md) has the rules for the folder and the secret check.

- **Views:** the Library page has "My library", "Found files" and "Compare". "Found files" is shown first.
- **Setup:** create a library in an empty folder, or open an existing one. Both ask for the folder in a native dialog. It can't be in a scan root or contain one, and a scan root that overlaps it can't be added. "Use another library" asks first, and then only forgets where the library is. If the library can't be used, the page says why, and another one can be chosen.
- **Adding a found file:** "Add to library…" is next to the preview, once the content is shown, so MCP settings have to be shown first. The dialog has the name, type, description, tags and text, which can all be changed. The name decides the item's folder. If that is taken, nothing is written, and the dialog stays open. The project's file never changes.
- **The secret check** runs while typing, on the text and the details. Each finding shows its line, or that it's in the details, its kind and a short hint. Saving isn't possible until the secrets are removed, or the user confirms that none of them is one. Any change needs a new confirmation. Without findings, the dialog says that it can't find all of them.
- **Items** can be searched by name, description and tags, and filtered by type. The keyboard works as in the list of files. An item whose details aren't valid is listed as "Not valid". Its files can be read, and its text can be edited, but not its details.
- **Content** shows one file at a time. Markdown is rendered, and other text is shown as source. MCP settings are only read after "Show". Types that DevLab can't write are only shown.
- **Editing** uses the same dialog, with the same check. The type and the folder stay the same. The file is compared with the version that was opened. If it changed in between, nothing is written to it. The text is saved first, then the details. If only the details can't be saved, the dialog shows why, and trying again doesn't save the text twice.
- **Unsaved changes:** closing the dialog, leaving the page and closing the window ask first.
- **Deleting** lists the item's files and moves its folder to the Recycle Bin or Trash, after a confirmation.
- **History** shows the last 100 commits of a file and what each one changed. It doesn't follow renames. It's empty until something is committed: DevLab does that from M18, and any other git tool can already.

## 5. Library sync (M18)
[ADR-0009](decisions/0009-library-folder.md) §9 to §11 has the rules.

- **Sync** is a view of the Library page. It has the same parts as a project's Git tab: changes, commits, history, branches, fetch, pull and push. SPEC-phase-2 §4 to §7 applies, with trust and hand-off. Pulling or switching branches also refreshes the items.
- **The remote** (the rest of 3.1) is shown at the top, without credentials. "Set remote…" needs trust, and then a native dialog asks about the exact address. If the user cancels, what they typed stays. Once the remote was used, it can only be changed in a terminal, and the button says so.
- **Before each commit,** the added lines and the message are checked for secrets. Findings show the file, line, kind and a short hint. Files that couldn't be fully checked are listed. Cancel has the focus, so Enter doesn't commit. Cancelling, or leaving the page, commits nothing and keeps the message. If anything changes while the question is open, it's asked again.
- **Another library** can't be chosen while git changes this one. A new one starts without the old one's commit message, error and trust.

## 6. Kits (M19)
[ADR-0010](decisions/0010-applying-kits.md) has the rules for where kits may write, for placeholders, and for the checks before writing.

- **Kits** is a view of the Library page. It lists the kits, and shows each one's files and where they go. A kit that isn't valid is listed as "Not valid". Files that the library doesn't have, or paths that aren't allowed, are marked.
- **Creating and editing:** a name, a description, and up to 200 files, each with a path in the project. Files are found with a search and can be used more than once. The suggested path is the item's own, if it has one file, or the file's name. Kits are checked for secrets, and fields that DevLab doesn't know are kept. The name decides a new kit's file, which stays the same later.
- **Deleting** moves the kit's file to the Recycle Bin or Trash, after a confirmation. Items and projects don't change.
- **Placeholders:** `{{project.name}}`, `{{project.stack}}` (the main stack's framework or name) and `{{project.description}}`, in Markdown and rules files. Others stay as they are, and the preview lists them.
- **Applying** starts with choosing a project whose folder can be used. Then every file is shown as "New", "Same already", "Needs a choice" or "Can't be applied", with its whole text. A different file is shown side by side with the project's.
  - Each different file has to be skipped, overwritten or merged by hand. New and different MCP settings also need a choice, after "Show".
  - Merging starts with the project's text. DevLab asks before it's lost: when going back, choosing another project, checking again, leaving the page or closing the window.
  - **Track** links the files to the library in `.devlab/kit.json`. Files that are the same already are tracked too. **Copy** doesn't, and forgets tracked files that it replaces. Skipped files stay as they were.
  - The confirmation lists the replaced, merged and new files. Cancel has the focus.
  - If anything changed since the preview, nothing is written. "Check again" reads everything again, and every choice has to be made again. If only some files could be written, or they can't be tracked, DevLab says which and why.

## 7. Drift and the AI Context tab (M20)
[ADR-0010](decisions/0010-applying-kits.md) §8 has the rules.

- **The AI Context tab** of a project lists its tracked files with their state, and then its other AI files. It says how many files are tracked and from which kits. The tab is part of the address. Other AI files have the same preview as in the Library, with "Add to library…".
- **States:** "In sync", "Update available", "Changed here" and "Both changed" are the four in ADR-0005. If both sides have the same content, the file is in sync, even if both changed. Two more are "Missing here" and "Can't be compared", with the reason. That's the case for paths that a kit can't write, files that the library doesn't have, another library, or none.
- **A file's details** show its item, kit and commit, what its state means, and both versions side by side. A missing file only shows the library's text. The library's version has this project's placeholders, so a new name, description or stack can also be an update. MCP settings are only shown after "Show".
- **Update from library…** is there for updates, files that both changed and missing files, for one or all of them. It works like applying a kit: each different file needs a choice, with the diff first, and the confirmation lists every file. Updated files are in sync. Merged ones count as changed here, unless the result is the same as the library's text.
- **Stop tracking…** removes a file from `.devlab/kit.json` after a confirmation. The file itself stays.
- A `.devlab/kit.json` that isn't valid is never changed. The tab says so, and still lists the AI files.
- Everything is read again when the tab opens, after an update, and with Refresh.

## 8. Acceptance criteria
1. Every rule in §1 has tests that try to break it, on Windows and macOS.
2. Files are found correctly in fixtures for each tool, in a monorepo, and in a project inside another one.
3. The AI files of 500 projects are found in under 10 s on an SSD, and scrolling a list of 5,000 files stays smooth.
4. A kit can be applied to three projects, and each drift state appears when it should.
5. Nothing is overwritten without a confirmation, and no test secret gets into the library without one.
6. The new screens are fully usable by keyboard, and axe finds no AA contrast problems in either theme.
7. Lint, typecheck and all tests pass in CI on Windows and macOS.

**Acceptance pass** (M20, 2026-12-01):

| # | How it was checked |
|---|---|
| 1 | Rust, unit and e2e tests for each rule. CI runs them on Windows and macOS. Each milestone's real Windows app was also tested with hostile files, except comparing (M16), which was tested with normal files |
| 2 | Unit and Rust tests, and the real app in M15 |
| 3 | Real Windows app (debug build), 501 projects with 4,970 AI files on an SSD. They were found in 0.8 s, when the files had just been created, so a first search can take longer. While scrolling, the longest frame took 15 ms |
| 4 | Real Windows app: one kit was applied to three projects. In sync, update available, changed here, both changed and missing all appeared when they should. Updates brought files in sync again |
| 5 | Unit, Rust and e2e tests, and the real app in M17, M18, M19 and M20 |
| 6 | e2e tests with the keyboard for each view, and axe (WCAG A and AA) on every view in both themes. It also found a problem in the sidebar, which is fixed |
| 7 | Checked for each milestone before its PR was merged |

Some checks still have to be done by hand:
- Create and open a library with the native folder dialogs, and answer the native questions about trust and the remote with yes.
- Fetch, pull and push a library with a real server, over HTTPS and SSH, also when sign-in fails.
- Close the window with unsaved changes to an item or kit, or with merged text.
- Use the new screens with a screen reader. The tests only check names, roles and the keyboard.
- Use the app on macOS. CI builds it and runs the automated tests there, but nobody has used it.
- Success criteria in the PRD: collect the author's own rules into a library, and use a kit in at least three real projects.

## 9. Milestones
| M | Contents |
|---|---|
| M15 | This spec; item types; finding AI context files, read-only (3.2, 3.3) |
| M16 | Grouping and comparing, read-only (3.4) |
| M17 | ADR; library setup, adding files with the secret check, browsing and editing (3.1 without the remote, 3.5, 3.6) |
| M18 | The library's remote (the rest of 3.1); library sync (3.11) |
| M19 | Kits, applying them, manifest (3.7–3.9) |
| M20 | Drift, updating from the library, AI Context tab; acceptance pass (3.10, 3.12) |
