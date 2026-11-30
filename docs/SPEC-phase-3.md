# Phase 3 Spec — AI context library

**Goal:** collect the AI rules, prompts and templates that are spread over many projects into one library, apply them to projects as kits, and see when a project and the library differ.

Covers PRD items 3.1–3.12. Read [ADR-0005](decisions/0005-ai-library-git-repo.md), [ADR-0007](decisions/0007-security-model.md) and [ADR-0008](decisions/0008-git-writes.md) first. §1 and §2 are detailed. Each later section is completed at the start of its milestone.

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
- **Setup:** create a library, or choose an existing one. The layout is in ARCHITECTURE.md. An optional remote URL is checked as in SPEC-phase-2 §5.
- **Adding a found file:** its name, type, tags and description, after the secret check (§1.5).
- **Browsing:** list, search, view and edit items with the editor from Phase 2, and see an item's history from git.
- This milestone starts with an ADR for the library folder and the secret check.

## 5. Library sync (M18)
Commit the library's changes, and pull and push them with the rules from SPEC-phase-2 §4 and §5.

## 6. Kits (M19)
- A kit has a name, items with their target paths, and placeholders (`{{project.name}}`, `{{project.stack}}`, `{{project.description}}`).
- **Applying** shows every file first. For each conflict, the user chooses to skip or overwrite it, or merges it by hand. The files are copied or tracked. Tracking writes `.devlab/kit.json`.

## 7. Drift and the AI Context tab (M20)
- The four states in ADR-0005, and "Update from library" with a diff first.
- The project's **AI Context** tab shows its AI files, kits and drift.

## 8. Acceptance criteria
1. Every rule in §1 has tests that try to break it, on Windows and macOS.
2. Files are found correctly in fixtures for each tool, in a monorepo, and in a project inside another one.
3. The AI files of 500 projects are found in under 10 s on an SSD, and scrolling a list of 5,000 files stays smooth.
4. A kit can be applied to three projects, and each drift state appears when it should.
5. Nothing is overwritten without a confirmation, and no test secret gets into the library without one.
6. The new screens are fully usable by keyboard, and axe finds no AA contrast problems in either theme.
7. Lint, typecheck and all tests pass in CI on Windows and macOS.

## 9. Milestones
| M | Contents |
|---|---|
| M15 | This spec; item types; finding AI context files, read-only (3.2, 3.3) |
| M16 | Grouping and comparing, read-only (3.4) |
| M17 | ADR; library setup, adding files with the secret check, browsing and editing (3.1, 3.5, 3.6) |
| M18 | Library sync (3.11) |
| M19 | Kits, applying them, manifest (3.7–3.9) |
| M20 | Drift, updating from the library, AI Context tab; acceptance pass (3.10, 3.12) |
