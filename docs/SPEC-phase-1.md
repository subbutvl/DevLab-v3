# Phase 1 Spec — Foundation

**Goal:** DevLab replaces the file explorer as the way the author finds and opens projects, across JS/TS, .NET and Tauri, on Windows and macOS.

Covers PRD items 1.1–1.14. Architecture terms (provider, candidate, allowlist) are defined in [ARCHITECTURE.md](ARCHITECTURE.md). Visual rules are in [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md).

## Out of scope for Phase 1
File browser and editing, git write operations, the AI library, scaffolding, disk sizes and cleanup, global hotkey, tray icon.

---

## 1. App shell
- One main window. Minimum size 960×600, default 1280×800. Size and position are saved (window-state plugin).
- Native title bar in v1 (no custom title bar).
- Layout: **sidebar** (220 px, collapsible to 48 px icons) + **content area**.
  - Sidebar top: app logo and name.
  - Sidebar navigation: **Projects**, **Library** ([Phase 3](SPEC-phase-3.md)), **Settings**.
  - Sidebar **Workspaces** section: "All projects" plus each workspace with a color dot and count. A "+" opens the create dialog. Right-click a workspace to rename, change color or delete.
  - Sidebar bottom: scan status (idle / scanning n of m) and a theme toggle.
- App menu (macOS menu bar, Windows window menu): Rescan all (Ctrl/Cmd+R), Settings (Ctrl/Cmd+,), Command palette (Ctrl/Cmd+K), Quit.
- Routes: `/onboarding`, `/projects`, `/projects/$projectId`, `/settings/$section`.
- A global error boundary shows a recoverable error screen with a "Copy details" button.

## 2. First-run onboarding (`/onboarding`)
Shown when there are no scan roots. Steps:

1. **Welcome:** one sentence about what DevLab does, and a privacy note ("Everything stays on this machine").
2. **Add folders:** the "Add folder" button calls `roots_add()` (native picker). Show the list of chosen folders with remove buttons. On macOS, add a note about the system permission prompt. At least one folder is required.
3. **Scan:** run the scan with a progress bar (folders visited, projects found) and a Cancel button.
4. **Review:** a table of found projects with checkboxes (all checked by default). Columns: name, stacks (icons), path (relative to its root), activity. A "Workspace" dropdown sets the target for the selected rows; it defaults to a workspace named "Personal", created automatically.
5. **Done:** import, then go to `/projects`.

Onboarding can be reopened from Settings → Scan roots ("Scan and import…"). After the first run, the same review screen opens as a dialog.

## 3. Workspaces
- Fields: name (1–40 characters, unique, case-insensitive), color (8 preset swatches), order.
- Create, rename, recolor, reorder (drag in the sidebar), delete.
- **Delete** asks where the workspace's projects should go (another workspace); it never deletes projects. The only workspace can't be deleted.
- "Personal" is created only when there are no workspaces, so renaming or deleting it doesn't bring it back.
- Besides dragging, "Move up" and "Move down" in a workspace's menu change the order (for keyboard use).
- A project belongs to exactly one workspace. To move projects: multi-select → "Move to…", or a field on the detail page.
- The active workspace selection is remembered (setting `ui.activeWorkspaceId`, or `all`).

## 4. Projects dashboard (`/projects`)
**Header:** workspace name, project count, last scan time, the buttons **Rescan** and **Add projects** (opens the review flow for chosen roots).

**Toolbar:** search (name, package/manifest names, path, tags, notes) · filters: Stack, Framework, Status, Has uncommitted changes, Favorites only · sort menu · Columns menu · "Reset filters" when filters are active.

**Table** (virtualized; row height 36 px):

| Column | Content | Sortable | Default |
|---|---|---|---|
| ★ | Favorite toggle (click toggles, doesn't open the row) | — | shown |
| Name | Folder name in mono font; second line: description or package name; badges `NEW`, `MISSING`, pin icon | yes | shown |
| Stacks | Stack icons (up to 3, +n); tooltip lists stack, framework and language | — | shown |
| Framework | Primary framework label | yes | shown |
| Git | Branch name; dot for uncommitted changes; ↑n ↓n; "no remote" warning icon; "—" if not a repo | — | shown |
| Activity | Relative time ("3d ago"); tooltip with the absolute date and source (git/files) | yes | shown, default sort (newest first) |
| Status | Status badge | yes | shown |
| Workspace | Name and color dot (only in "All projects") | yes | shown in All |
| Artifacts | Build-folder chips (`node_modules`, `bin/obj`, `target`) | — | hidden |
| Tags | Up to 2 tags, +n | — | hidden |
| Path | Path relative to its root | yes | hidden |
| Actions | Open in editor · Terminal · Reveal · ⋯ menu (Copy path, Pin, Move to…, Refresh, Remove from DevLab) | — | shown |

- Pinned projects always sort to the top, inside the current sort.
- Click or Enter on a row opens the detail page. Space toggles selection. Ctrl/Cmd+click selects several rows.
- Multi-select action bar: Move to…, Add tag, Favorite, Remove from DevLab.
- "Remove from DevLab" only removes the project from the list (after confirmation); the folder is never touched.
- Column visibility, sort and filters are saved per workspace.
- Empty states: no projects ("Add folders to get started"), no matches ("Clear filters"), workspace empty ("Move projects here or add projects").

Details:
- Going back from a project's details restores the search and focuses the project's row.
- Tags have at most 30 characters. Those that differ only in case are the same tag, and the spelling already in use wins. A row's menu can add tags and pin too.
- In views saved before tags existed, the Tags column starts hidden.
- Moving projects opens a dialog that lists them and asks for the workspace; the change then shows right away.
- Bulk actions apply only to selected projects that the current filters show. A row's menu applies to the whole selection if that row is selected, otherwise to that row.
- The row actions stay in view when the table scrolls sideways. They are disabled, with the reason, if the project's folder is missing or its scan root was removed.
- The search text isn't saved with the view. Views saved with the old "Modified" column use Activity instead.
- Sorting by status goes from Active to Stale; projects whose status isn't known yet come last.
- "Refresh" isn't available once a project's scan root was removed, because DevLab may no longer read the folder.
- Keyboard: arrows, Page Up/Down, Home and End move between rows; Ctrl/Cmd+A selects all; Escape clears the selection.

## 5. Project detail (`/projects/$projectId`)
- **Header:** back link, stack icon, name, status badge, favorite and pin toggles, actions (Editor, Terminal, Reveal, ⋯).
- **Tabs:** **Overview** (Phase 1); Files and Git (Phase 2) are in [SPEC-phase-2.md](SPEC-phase-2.md); AI Context appears disabled with a "Phase 3" tooltip.
- **Overview layout:** two columns (left 320 px, right flexible).
  - **Left:**
    - Info: path (copy button), workspace (dropdown), activity (with source), added date, last scanned.
    - Git: branch, remote URL (click opens it in the browser), changes, ahead/behind, last commit message and date.
    - Stacks: one card per stack with framework, language, package manager, version or target framework, and its folder (e.g. `frontend/`).
    - Tags: editable chips.
    - Notes: a textarea that saves automatically after 500 ms of no typing.
  - **Right:**
    - README preview (rendered, read-only in Phase 1; "Edit" arrives in Phase 2). If there's no README: "No README" plus a hint.
    - Below it, collapsible panels: Scripts (name → command), Dependencies (grouped by stack, runtime/dev, with versions; filter box).
- Choosing another workspace asks for confirmation first, like "Move to…".
- Notes are also saved when the field or the page is left. If saving fails, the text stays with a "Retry" button. If the page is already closed, the error message can copy it.
- The remote links to its web page. SSH remotes are converted, unless the host is an alias from the SSH config (it has no dot).
- **README:** `README.md` in the project folder, up to 256 KB. Raw HTML is dropped. Web links open in the browser, and links to headings scroll there. Links to files open in the Files tab. Images are shown as links (ADR-0007 §5).
- Scripts can be copied but not run.
- **Locate…** shows the old and new folder and asks for confirmation. A folder that belongs to another project is refused. The name, stacks, git and activity are read again. The scan root must still exist, or be added again first.
- If the project's **scan root was removed**, a banner links to the scan root settings.
- If the project is **missing**: a warning banner with **Locate…** (pick the new folder; it must be inside an allowed root; keeps the id and metadata) and **Remove from DevLab**.

## 6. Scanning and refresh
- Only one scan runs at a time. **Rescan** runs in the background with its progress (and a Cancel button) in the sidebar; a dialog opens only when there are new projects to review.
- **Rescan all:** scans every root, updates known projects (by path), shows new projects in the review dialog (never imported without review), marks missing ones.
- **Refresh one project:** re-runs detection, git summary and activity for that path only.
- New projects get their git summary and activity before the review. Known projects are refreshed right after the scan.
- A refresh also updates "missing": set when the folder is gone, and cleared when it's back.
- Only one refresh runs at a time. A request during a refresh starts one more when it ends. Progress is shown in the sidebar.
- **Background refresh:** on app start and when the window regains focus (at most every 5 min), refresh the git summary and activity for **all** projects. Concurrency limit: 8.
- The scan setting `maxDepth` defaults to 4 (range 1–8) and is set for each root. Extra ignore patterns are folder names that may contain `*`. They ignore case, are added to the built-in skip list, and can't match every folder.
- Changing the depth or ignore patterns affects the next scan. Projects already in DevLab stay and aren't marked missing while their folder exists.
- The ignore list includes `node_modules`, `.git`, `bin`, `obj`, `target`, `dist`, `build`, `out`, `.next`, `.nuxt`, `.turbo`, `.vite`, `.cache`, `coverage`, `.idea`, `.vs`, `.vscode`, and all hidden folders.

## 7. Stack detection rules (Phase 1 providers)
**node**
- The package manager comes from the lockfile: `pnpm-lock.yaml` → pnpm, `yarn.lock` → yarn, `bun.lockb`/`bun.lock` → bun, `package-lock.json` → npm. Without a lockfile, it comes from `packageManager` in `package.json` (M30), otherwise npm.
- Framework, first match wins: `electron` → Electron · `next` → Next.js · `nuxt` → Nuxt · `@angular/core` → Angular · `@sveltejs/kit` → SvelteKit · `svelte` → Svelte · `vue` → Vue · `expo` → Expo (M28) · `react` → React · otherwise Node.js.
- Language: TypeScript if `typescript` is a dependency or a `tsconfig.json` exists, otherwise JavaScript.
- A `package.json` with a `workspaces` field, or a `pnpm-workspace.yaml`, counts as a monorepo: one project with the note "monorepo". Its packages are not separate projects.

**dotnet**
- Find `*.sln`/`*.slnx` at the project root, or `*.csproj`/`*.fsproj` up to depth 2.
- From each csproj read `Sdk`, `TargetFramework(s)` and `PackageReference` (name and version).
- Framework label:
  - `Microsoft.NET.Sdk.Web` → ASP.NET Core.
  - `Microsoft.NET.Sdk.BlazorWebAssembly`, or a `Microsoft.AspNetCore.Components.WebAssembly` package → Blazor.
  - `<UseMaui>true` → .NET MAUI.
  - `<UseWPF>`/`<UseWindowsForms>` → WPF/WinForms.
  - `OutputType Exe` → Console.
  - Otherwise Class Library.
- Language: C# (`.csproj`) or F# (`.fsproj`). Package manager: nuget.

**tauri**
- `src-tauri/tauri.conf.json` exists → stack `tauri`, framework "Tauri", language Rust.
- The Tauri version comes from `src-tauri/Cargo.toml` (`tauri = "…"`).
- The Node provider reports the frontend separately, so the project shows Tauri plus React (for example).

**Project boundaries:** see ARCHITECTURE → Scanning. Required fixtures and expected results:

| Fixture | Expected |
|---|---|
| `vite-react-ts` | 1 project · node/React/TypeScript/npm |
| `next-pnpm` | 1 project · node/Next.js/pnpm |
| `fullstack` (`frontend/` React + `backend/` Express) | 1 project · two node stacks (roots `frontend`, `backend`) |
| `dotnet-sln` (sln + WebApi + ClassLib) | 1 project · dotnet/ASP.NET Core, two csproj entries |
| `tauri-react` | 1 project · tauri + node/React |
| `pnpm-monorepo` | 1 project · node, monorepo |
| `git-only-docs` (`.git`, no manifest) | 1 project · no stacks, shown as "Other" |
| `nested-repos` (repo containing another repo deeper than depth 2) | 2 projects |

## 8. Git summary (read-only)
- Commands: `git status --porcelain=v2 --branch -z`, `git log -1 --format=%ct%x1f%s` (a Unix time, so dates sort correctly across time zones) and `git remote get-url origin`. Two more run first as safety checks; see ARCHITECTURE → Git integration.
- Remote URLs never contain credentials. Submodules only count as changed when they point to a different commit.
- Timeout 5 s per project, for all commands together. Errors → `git: null` plus an error tooltip; the project still shows, and keeps the last activity date git gave.
- If `git` isn't installed: a one-time banner, and the git column is hidden.

## 9. Launch actions
- **Editors (built in):** VS Code, Cursor, Visual Studio (Windows), Rider, WebStorm, plus Custom.
- **Terminals:** Windows Terminal, PowerShell, cmd (Windows); Terminal, iTerm, Warp (macOS); plus Custom.
- Each one is checked at startup and when Settings opens (on PATH or app installed); missing ones are shown disabled.
- Defaults: the first editor and terminal found. If the chosen app isn't installed any more, the next choice is used: the default app, then the first one found.
- **Custom** programs are added in Settings → Apps: a name and one argument per line. The program is then chosen in a native file picker, and the exact command is confirmed in a native dialog (ADR-0007 §7).
- Editors need `{path}` in an argument. Terminals start in the project's folder, and shells can't use `{path}`.
- Clicking twice within a second opens a project only once.
- A failed launch shows a toast with the error and an "Open settings" link.
- A project can override the editor (⋯ → "Open with…", the choice is remembered per project).

## 10. Settings (`/settings/$section`)
| Section | Settings |
|---|---|
| General | Theme (System/Light/Dark), default workspace for imports, date format (relative/absolute) |
| Scan roots | List (path, max depth, last scanned, project count), Add/Remove, "Scan and import…", extra ignore patterns |
| Apps | Default editor and terminal, detected apps list, custom command templates (`{path}`) |
| Activity | Status thresholds in days (active, recent, dormant), background refresh on/off |
| About | Version, data folder path (Reveal button), "Reset all data" (two steps: what will be removed, then typing "reset"). Not available during a scan or refresh |

Removing a scan root asks: keep its projects (marked "root removed"), or remove them from DevLab.

## 11. Command palette (Ctrl/Cmd+K)
- Fuzzy search over projects (name, package name, tags) and commands (Rescan, Settings, New workspace, Switch workspace, Toggle theme).
- On a project: Enter = open in editor · Ctrl/Cmd+Enter = open details · Alt+Enter = open terminal.
- Recently opened projects rank higher (remembered `lastOpenedAt`). This counts opening the project in an editor, a terminal or its details page. The effect fades over time and doesn't put a project above a clearly better match.
- Before anything is typed, it suggests 8 projects (recently opened first, then pinned, favorites and the most active) and all commands. A search shows at most 50 results.
- Every word must match. Letters that only appear in order count too, unless they are far apart.
- If a project can't be opened (its folder is missing or its scan root was removed), Enter shows its details.
- It doesn't open over a dialog or menu. A click does the same as Enter.

## 12. Acceptance criteria
1. On a clean Windows 11 machine and a clean macOS 14 machine, installing and running the app shows onboarding, and adding a root scans and imports successfully.
2. All fixtures in §7 produce the expected results (automated tests).
3. Scanning the author's `D:\OrganizedProjects\Projects` (depth 4) finds every project the V2 prototype found, plus the .NET and Tauri projects, in under 10 s.
4. A repo with a commit made today shows `active`, with activity source "git", even if the folder's own modified date is old.
5. Open in editor, open terminal and reveal work for VS Code, Cursor, Windows Terminal and Terminal.app.
6. No IPC command reads a path outside an allowed root (Rust tests include `..` and symlink escape attempts).
7. A workspace can be deleted with its projects moved to another workspace, with no project lost.
8. The table stays smooth (no visible lag on scroll or filter) with 1,000 projects (synthetic data).
9. The dashboard and detail page are fully usable by keyboard; both themes pass AA contrast.
10. Lint, typecheck and all tests pass in CI on Windows and macOS.

## 13. Milestones
| M | Contents |
|---|---|
| M1 | Scaffold: Tauri 2 + React + TS + Tailwind + shadcn; CI; lint/test setup; app shell with sidebar and routes |
| M2 | Rust: roots allowlist, path security, `scan_roots`, `fs_read_text`, `fs_stat` + tests |
| M3 | Core: provider interface, node/dotnet/tauri providers, fixtures + tests, scanning pipeline |
| M4 | SQLite schema and repositories; onboarding flow; import |
| M5 | Dashboard table, filters, workspaces, multi-select |
| M6 | Git summary, activity, status; background refresh |
| M7 | Launch actions, app registry, settings screens |
| M8 | Detail page, command palette, favorites, pins, notes, tags; acceptance pass |
