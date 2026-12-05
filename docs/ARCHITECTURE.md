# DevLab — Architecture

## Overview

```
┌──────────────────────────── DevLab (Tauri 2 app) ────────────────────────────┐
│                                                                              │
│  WebView: React 19 + TypeScript                                              │
│  ┌──────────────┐   ┌───────────────────────┐   ┌──────────────────────────┐ │
│  │ UI (routes,  │──▶│ core/ (pure TS domain)│──▶│ lib/ipc (typed wrappers, │ │
│  │ features,    │   │ stack providers,      │   │ zod-validated results)   │ │
│  │ components)  │   │ status, kits, drift   │   └────────────┬─────────────┘ │
│  └──────┬───────┘   └───────────────────────┘                │ invoke()      │
│         │ TanStack Query / Zustand                           │               │
│  ┌──────▼───────┐                                            │               │
│  │ db/ (SQLite  │ tauri-plugin-sql                           │               │
│  │ repositories)│                                            │               │
│  └──────────────┘                                            │               │
├──────────────────────────────────────────────────────────────┼───────────────┤
│  Rust (src-tauri): a small layer for system access           ▼               │
│  commands/: scan · fs · git · launch · secrets · github · process            │
│  security/: path allowlist (roots.json) · canonicalize · trash-only delete   │
└──────────────────────────────────────────────────────────────────────────────┘
          │                    │                 │                 │
       file system       system `git`      editors/terminals   OS keychain / GitHub API
```

**The rule of thumb** ([ADR-0002](decisions/0002-logic-in-typescript.md)):
- **Rust does system access**: walking folders, reading and writing files, running processes, git, the keychain, network calls with secrets. It also enforces safety.
- **TypeScript does everything else**: detecting what a folder *is*, status rules, kits, drift, and all UI.
- Rust commands are small, typed and specific to one job. The webview **never** gets general shell access or file access to arbitrary paths.

## Tech stack

| Layer | Choice |
|---|---|
| Shell | Tauri 2 (Windows: WebView2; macOS: WKWebView) |
| UI | React 19, TypeScript (strict), Vite |
| Styling | Tailwind CSS 4, shadcn/ui (Radix), lucide-react, Geist / Geist Mono |
| Routing | TanStack Router (file-based, type-safe) |
| Server state | TanStack Query (wraps IPC calls: caching, refetching, loading states) |
| UI state | Zustand (small stores: palette, selection, layout) |
| Tables | TanStack Table + TanStack Virtual |
| Forms | react-hook-form + zod |
| Markdown | react-markdown + remark-gfm + rehype-highlight (raw HTML dropped, loaded only when needed); CodeMirror 6 for showing and editing code (languages load only when needed) |
| Persistence | SQLite via `tauri-plugin-sql` (registry, settings, library index); `sql.js` (dev only) runs the same SQL in unit tests and the browser mock |
| Tauri plugins | dialog, sql, window-state, global-shortcut (Phase 2), fs (not exposed to the webview, see Security) |
| Rust crates | `windows` (Recycle Bin; only in `trash/windows.rs`), `trash` (macOS only, see ADR-0007 §4), `base64` (image previews), `open` (web links, see Security), `dunce` (canonical paths without `\\?\` prefixes), `uuid`, `serde`, `tokio`, `keyring` (Phase 6), `reqwest` (Phase 6) |
| Tests | Vitest + Testing Library (TS), `cargo test` (Rust), Playwright against a mocked IPC layer (UI flows) |
| Tooling | pnpm, ESLint + Prettier, rustfmt + clippy, GitHub Actions (Windows and macOS). TypeScript is pinned to 6.x until typescript-eslint supports TS 7. `@tauri-apps/api` must match the `tauri` crate's minor version (`tauri build` refuses a mismatch); it is pinned to `~2.12` because `tauri-plugin-dialog` 2.x does not yet support tauri 2.13. Add shadcn components with `pnpm ui:add <name>` (wraps the CLI and fixes its import paths). |

## Repository layout

```
DevLab-v3/
├── src/                        # React app
│   ├── app/                    # providers, router setup, error boundary
│   │   └── shell/              # sidebar layout, theme toggle, native-menu wiring
│   ├── routes/                 # TanStack Router file routes (thin: compose features)
│   ├── features/               # one folder per feature: UI + hooks + queries
│   │   ├── projects/
│   │   ├── workspaces/
│   │   ├── palette/            # command palette
│   │   ├── onboarding/
│   │   ├── settings/
│   │   ├── files/              # file tree and previews (Phase 2)
│   │   ├── git/                # Phase 2
│   │   └── library/            # Phase 3
│   ├── core/                   # PURE TypeScript domain logic — no React, no Tauri imports
│   │   ├── providers/          # stack providers: node/, dotnet/, tauri/ + registry
│   │   ├── scanning/           # turns scan candidates into projects
│   │   ├── projects/           # dashboard filters, sorting and saved views
│   │   ├── activity/           # reading git and activity, status buckets
│   │   ├── kits/               # Phase 3: placeholders, manifest, drift
│   │   └── types.ts
│   ├── db/                     # SqlClient, migrations.ts (numbered), migrate.ts, repositories (projects, scanRoots, workspaces, stackPresets)
│   ├── lib/
│   │   ├── ipc/                # typed invoke() wrappers + zod schemas, one file per command group; mock.ts = browser fake
│   │   ├── stores/             # Zustand stores (theme, layout)
│   │   ├── hooks/              # generic React hooks
│   │   ├── queryKeys.ts
│   │   └── utils/              # cn(), format.ts
│   └── components/
│       ├── ui/                 # shadcn components (generated, lightly edited)
│       └── common/             # shared app components (StatusBadge, StackIcon, EmptyState…)
├── src-tauri/
│   ├── src/
│   │   ├── main.rs / lib.rs
│   │   ├── commands/           # scan.rs, fs.rs, git.rs, launch.rs, secrets.rs, github.rs
│   │   ├── security/           # roots.rs (allowlist), paths.rs (canonicalize + containment)
│   │   └── error.rs            # one error type, serialized to the UI
│   ├── capabilities/           # Tauri permission files
│   └── tauri.conf.json
├── tests/fixtures/projects/    # sample project folders for provider and scanner tests
└── docs/
```

## Core concepts and data model

```ts
type StackId = "node" | "dotnet" | "tauri";          // extend by adding a provider

interface Workspace { id: string; name: string; color: string; sortOrder: number; createdAt: string }

interface ScanRoot  { id: string; path: string; maxDepth: number; lastScannedAt: string | null }

interface Project {
  id: string;                 // UUID; the path is unique, so the id survives a re-scan
  path: string;               // absolute, canonical
  name: string;               // folder name (display)
  workspaceId: string;
  description: string;        // README summary → manifest description → ""
  stacks: StackInfo[];        // one or more; ordered by importance
  primaryStack: StackId | null; // null = no known stack, shown as "Other"
  git: GitSummary | null;     // null = not a repo
  lastActivityAt: string;     // see "Activity" below
  activitySource: "git" | "files";
  status: "active" | "recent" | "dormant" | "stale" | "archived";
  artifacts: ArtifactDir[];   // build folders found (name, relative path)
  favorite: boolean; pinned: boolean; notes: string; tags: string[];
  lastOpenedAt: string | null; // editor, terminal or details page; ranks the palette
  missing: boolean;           // folder gone from disk
  archive: { kind: "marked" | "moved" | "zipped"; zipPath: string | null; archivedAt: string } | null; // Phase 7
  isNew: boolean;             // part of the most recent import
  addedAt: string; scannedAt: string;
}

interface StackInfo {
  stack: StackId;
  root: string;               // relative path where this stack lives ("", "frontend", "src-tauri"…)
  framework: string | null;   // "React", "Next.js", "ASP.NET Core", "Blazor"…
  language: string;           // "TypeScript", "C#", "Rust"…
  packageManager: string | null; // npm | pnpm | yarn | bun | nuget | cargo
  manifestName: string | null;   // package.json name, csproj AssemblyName…
  manifestDescription: string | null; // fallback for the project description
  version: string | null;        // package.json version, Tauri crate version…
  targetFramework: string | null; // .NET: net8.0 …
  monorepo: boolean;             // one stack managing several packages (workspaces)
  scripts: Record<string, string>;
  dependencies: Dependency[];    // { name, version, dev: boolean }
}

interface GitSummary {
  branch: string | null; detached: boolean;
  lastCommitAt: string | null; lastCommitMessage: string | null;
  dirtyCount: number; untrackedCount: number;
  remoteUrl: string | null; ahead: number; behind: number;
}
```

Phase 3 adds `LibraryItem`, `Kit`, `KitItem` and `KitApplication` (see "AI context library").

### SQLite tables (Phase 1)
`workspaces`, `scan_roots`, `projects`, `project_stacks`, `project_tags`, `settings` (key/value JSON), `schema_migrations`, since M33 `stack_presets` (the user's own presets: a name and a JSON array of choice ids), since M34 `project_sizes` (the last measured size of each project, deleted with it), and since M39 `dependency_checks` (the last dependency check of each stack, per project and stack folder, as a JSON report; deleted with its project). M39 also adds `runtime_version` to `project_stacks`. Since M40 `project_runs` keeps the last build and the last test of each stack (per project, stack folder and kind: the command, when it started, how long it took, the outcome, the exit code and the last 200 lines of output, as JSON; deleted with its project). Dependencies are stored as JSON on `project_stacks`; they are never queried relationally in v1.

How the database is used:
- `devlab.db` lives in the app config folder (the same folder as `roots.json` on Windows and macOS). Rust preloads it (`plugins.sql.preload` in `tauri.conf.json`); the webview may only `select` and `execute` on it.
- Repositories take a `SqlClient` (`execute`, `select`, `$1` placeholders). The app uses the Tauri plugin (`src/lib/ipc/sql.ts`); tests and the browser mock use sql.js (`src/lib/ipc/sqljs.ts`). Every row is parsed with zod; JSON columns fall back to empty values when corrupt.
- Migrations run on first use (`getDb()`). Each one is a single multi-statement `execute` wrapped in `BEGIN…COMMIT`, because separate `execute` calls may run on different pooled connections. For the same reason, multi-step writes (import, rescan) aren't one transaction; they're written to be safe to retry (an import skips paths that already exist).
- **Write queue** (`src/db/writeQueue.ts`): writes that take several statements (import, rescan, moving or removing projects, deleting a workspace, syncing or removing scan roots) run one after another, so they can't mix. Queued functions must not call each other, because that would deadlock. Anything a queued write depends on must be read **inside** the queue: `syncScanRoots` reads Rust's allowlist there, because an older copy could undo a folder added in the meantime.
- **Foreign keys** are enforced by the plugin's driver (sqlx), so child rows are deleted first. The sql.js client turns them on too, so tests behave like the app.
- Migration 2 adds `git` (JSON), `git_error`, `last_activity_at` and `activity_source` to `projects`. Migration 3 adds `editor_id`. Migration 4 adds `last_opened_at`.
- Tags that differ only in case are the same tag (`COLLATE NOCASE`, which covers only ASCII letters; `core/tags.ts` covers the others).
- Git and activity results are saved only if the project is still at the path they were read from. Otherwise, a refresh that started before "Locate…" could mark the project as missing again.
- **Edits to projects** (`features/projects/edits.ts`) show right away and are saved one at a time. The list is read again only after the last one, because earlier it would undo edits that aren't saved yet.
- "Reset all data" must empty every table except `schema_migrations`. A test fails if a new table is left out.
- `settings` holds JSON values; its keys are listed in `src/db/settings.ts` (`preferences`, `activity`, `ui.activeWorkspaceId`, `ui.gitBannerDismissed`, `ui.projectView.<scope>`).
- `projects.is_new` marks the latest import into a workspace; each import clears it for the other projects in its target workspaces.

## Stack providers

Every stack is a provider. The core never mentions npm or dotnet directly.

```ts
interface StackProvider {
  id: StackId;
  displayName: string;
  /** Higher sorts first and decides primaryStack (tauri 30 > dotnet 20 > node 10). */
  priority: number;
  /** File names, `*` globs or relative paths that make a folder a project. Sent to Rust's scanner. */
  markers: string[];
  /** Folders this stack produces, relative to each stack root; skipped while scanning and shown as artifacts. */
  artifactDirs: string[];
  /** Icon for a detected stack: a file pair in public/stack-icons/. */
  iconFor(stack: StackInfo): string;
  /** Given the marker files found in a project, return details for this stack, or null. */
  detect(ctx: DetectContext): Promise<StackInfo[] | null>;
  /** Runtimes the stack asks for, with when their support ends (Phase 7). No network. */
  runtimes(stack: StackInfo): RuntimeUse[];
  /** The tool id that Rust runs, the registry for the confirmation, and how to read the answer;
   *  or why the stack can't be checked (Phase 7, ADR-0014). */
  dependencyCheck(stack: StackInfo): DependencyCheck | { unsupported: string };
  /** Which of build and test it can run, and with which tool (Phase 7, ADR-0015). */
  runCommands(stack: StackInfo): RunSupport;
}

interface DetectContext {
  projectPath: string;
  markersFound: string[];                     // relative paths, e.g. "frontend/package.json"
  readText(relPath: string): Promise<string | null>;   // IPC → Rust (size-capped, scoped)
  exists(relPath: string): Promise<boolean>;           // lockfiles, tsconfig.json… (fs_stat)
}
```

| Provider | Markers | Artifact folders | Notes |
|---|---|---|---|
| `node` | `package.json` (+ lockfile → package manager) | `node_modules`, `dist`, `build`, `.next`, `.nuxt`, `.turbo`, `.vite`, `out`, `coverage` | Framework order: Electron, Next.js, Nuxt, Angular, Vue, Svelte/SvelteKit, React, Node.js |
| `dotnet` | `*.sln`, `*.slnx`, `*.csproj`, `*.fsproj`, `global.json` | `bin`, `obj` | One stack per csproj/fsproj (found by the scanner or referenced from a root `.sln`/`.slnx`), apps before consoles before libraries. Parse csproj XML: SDK, TargetFramework, PackageReference; project type from SDK and packages (Web API, Blazor, MAUI, console, library) |
| `tauri` | `src-tauri/tauri.conf.json` | `target` (inside `src-tauri/`) | Claims the Rust part; the JS frontend is still reported by `node`. Version from `tauri` in `src-tauri/Cargo.toml` |

The provider registry (`core/providers/registry.ts`) is the only place that lists providers. A project's `stacks` is the combined list in priority order, and `primaryStack` is the first one (tauri > dotnet > node). A provider that throws is recorded in the draft's `detectionErrors`; the project is still listed.

## Scanning

1. **Rust `scan_roots`** walks each root (a depth-bounded `std::fs` walk; the boundary rules below keep it small, so no gitignore support is needed):
   - It skips hidden folders, the default ignore list and every provider's `artifactDirs`, and never follows symlinks or junctions.
   - Markers are file names (`package.json`), file-name globs with `*` (`*.csproj`) or relative paths (`src-tauri/tauri.conf.json`), matched case-insensitively.
   - It finds **project boundaries**, in this order:
     1. A folder containing `.git` is a project.
     2. Otherwise, a folder containing any provider marker is a project.
     3. Otherwise, a folder with both `frontend/` and `backend/` sub-folders is one full-stack project.
     4. Inside a project, markers are collected up to **depth 2** (so `frontend/package.json`, `backend/Api/Api.csproj` and `src-tauri/tauri.conf.json` all belong to one project). Marker folders inside a project never become projects of their own.
     5. A repository (`.git`) nested **more than two levels** inside a project is a separate project; shallower ones (submodules) belong to the outer project.
   - It respects `maxDepth` (default 4, max 8), sends progress events (`scan://progress` with `{ scanId, rootId, rootIndex, rootCount, dirsVisited, candidatesFound }`) and stops early on `scan_cancel(scanId)`.
   - Projects reached through nested roots are returned once.
2. It returns `{ candidates: ScanCandidate[], cancelled }`, where `ScanCandidate` is `{ rootId, path, markersFound[], hasGit, dirModifiedAt }`. (Rust sends times as epoch milliseconds; `src/lib/ipc` converts them to ISO 8601.)
3. **TS `core/scanning`** (`detectProjects`, 8 at a time) runs the providers on each candidate, reads the README summary and checks which artifact folders exist, producing `ProjectDraft`s. The git summary and activity are added in M6. Its I/O (`ScanIO`) is injected: `src/lib/ipc/scanIO.ts` in the app, the real file system in fixture tests.
4. The UI shows the drafts for review. Import writes them to SQLite.

Re-scan updates known projects by path. A known project that isn't found is marked `missing` only after checking that its folder is really gone: after a change in the settings, it may just be too deep or ignored. Projects are never removed automatically.

## Activity and status
- `lastActivityAt` is the **last commit date** for a git repo with commits. Otherwise it's the **newest file modification time**, from a bounded walk that skips ignored and artifact folders and stops after 5,000 files.
- Uncommitted changes in a repo: activity is the later of the last commit and the newest changed file.
- If git fails or isn't installed, a repo keeps the last date git gave. File times would be misleading: in a fresh clone, for example, every file is new. Without an earlier date from git, file times are used.
- If there are no files either, the folder's own modified date is used.
- The walk covers the folders closest to the top first. It also stops after 5,000 folders or 5 seconds, and never follows links.
- The status isn't stored. `core/activity/status.ts` works it out when it's shown, because it depends on the settings and the current time.
- `archived` isn't one of the computed statuses: it's the project's `archive` field, set only by the user (Phase 7, M38). The projects list shows an `ARCHIVED` badge, and Triage puts it in its own bucket.
- Status: `active` < 7 days · `recent` < 30 days · `dormant` < 180 days · `stale` ≥ 180 days · `archived` is set only by the user.
- The thresholds are settings.

## IPC contract
- All commands go through `src/lib/ipc/*`. Results are validated with zod; no raw `invoke()` calls in features.
- Rust returns `Result<T, AppError>`. `AppError` is `{ code: "NOT_ALLOWED" | "NOT_FOUND" | "TIMEOUT" | "GIT_FAILED" | "LAUNCH_FAILED" | "INVALID_INPUT" | "NOT_TRUSTED" | "CONFLICT" | "CANCELLED" | "IO", message, detail? }`.
- Long-running commands send events (`scan://progress`, `git://progress`, `scaffold://output`) and can be cancelled through a token.

**Phase 1 commands:**

| Command | Purpose |
|---|---|
| `roots_add()` | Opens the native folder picker **in Rust**, adds the chosen folder to the allowlist, returns it (`null` if cancelled; refuses files and whole drives; re-adding returns the existing root) |
| `roots_list()` / `roots_remove(id)` | Manage the allowlist |
| `health_measure(measureId, projects)` / `health_cancel(measureId)` | Measures the disk size of each project and of its build folders, never following links (Phase 7, `health.rs`). `projects` is `{ path, artifacts }[]`, with the build folders relative to the project, at most 100,000 build folders in all. Each one gets its own result or error. Sends `health://progress`. Changes nothing |
| `health_clean_check(cleanId, projects)` / `health_clean(cleanId, projects)` | Cleanup (Phase 7, `cleanup.rs`). Same `projects` as `health_measure`. Each build folder is checked again: a real folder inside its project, and no file in it that git tracks (`git ls-files`; a project inside a larger repository keeps its folders). The check measures each one and changes nothing; `health_clean` moves each one to the Recycle Bin or Trash right after checking it. One result per folder, with why it stays. Sends `health://clean-progress`; `health_cancel` stops both before the next folder |
| `scan_roots(scanId, roots, markers, skipDirs)` / `scan_cancel(scanId)` | Walks the roots and returns candidates; cancellable. `roots` is `{ id, maxDepth }[]`, so each root has its own depth. Names in `skipDirs` may contain `*` |
| `fs_read_text(path, maxBytes)` | Reads a UTF-8 text file within an allowed root (`maxBytes` ≤ 1 MiB; returns `truncated`) |
| `fs_stat(paths[])` | Checks whether paths exist and gets size and modified time (≤ 2,000 paths; one path outside the roots fails the whole call) |
| `activity_newest_mtime(path, skipDirs, limit)` | Bounded walk for file-based activity |
| `git_version()` | The installed git version, or `null` |
| `archive_folder_get()` / `archive_folder_choose()` | The archive folder (Phase 7, `archive.rs`, [ADR-0016](decisions/0016-archiving-projects.md)). Chosen only in the native picker, kept in `archive.json`; it must be inside a scan root and not one itself. `get` returns null if it's no longer allowed |
| `archive_check(request)` / `archive_run(archiveId, request, destination)` | `request` is `{ path, kind: "move" \| "zip", artifacts, includeBuildFolders }`. `check` changes nothing: it returns where the project would go, its files and size, and the build folders left out, or why it can't be done. `run` checks everything again and refuses a different `destination`. Moving is one rename on the same drive. Zipping walks the project without following links (and refuses links), writes the zip with `create_new`, reads it all back, then moves the project to the trash; on any failure the zip goes to the trash instead. Sends `archive://progress`; `health_cancel` stops it until the zip is checked |
| `deps_check(checkId, path, root, tool)` | A dependency check (Phase 7, `deps/`, [ADR-0014](decisions/0014-registry-checks.md)), only after the user confirmed. `root` is the stack's folder, relative to the project, and must be a real folder inside it; `tool` is `npm` or `dotnet`, and Rust has their two commands with fixed arguments (npm through Node.js with npm's own file, no scripts, and only the system's programs on its PATH; .NET with `--no-restore`, naming the folder's only solution, or else its only project, so a folder with both works). Programs in a scan root or the library are never used. Returns each command's exit code, stdout (up to 16 MB) and the start of stderr; the provider reads them. 2 minutes per command; `health_cancel` stops the whole process tree |
| `run_plan(request)` | What a build or test would run (Phase 7, `runs/`, [ADR-0015](decisions/0015-running-project-commands.md)): the command line, the npm scripts it runs (`pre<kind>`, `<kind>`, `post<kind>`), and the .NET solution or project it names. `request` is `{ path, root, tool, kind }`: `tool` is `npm` or `dotnet`, `kind` is `build` or `test`, and `root` must be a real folder inside the project. Runs nothing |
| `run_start(runId, request, confirmed)` | Runs it, only in a trusted repository (ADR-0008) and only if `run_plan` still gives exactly `confirmed`. npm runs through Node.js with npm's own file, .NET with the named solution or project; both get the user's own environment. One at a time in the whole app; 20 minutes; `health_cancel` stops the whole process tree. Streams the first 2,000 lines as `run://output` `{ runId, line }` and returns the outcome (passed, failed, stopped, timed-out), the exit code, how long it took and the last 200 lines. Secrets are hidden in every line first (`runs/redact.rs`) |
| `git_summary(path, skipDirs)` | Read-only summary plus the newest uncommitted change, or `null` if the folder isn't a repository. Since Phase 7 also the stashes (`status --show-stash`) and the commits that exist only here (`rev-list --count HEAD --branches --not --remotes`, up to 1,000; `null` if git couldn't count them). At most 8 run at a time |
| `project_locate()` | "Locate…": opens the native folder picker and returns `{ rootId, path }`, or `null` if cancelled. The folder must be inside an allowed root |
| `link_open(url)` | Opens an `http` or `https` link in the system browser |
| `project_inspect(path, markers, skipDirs)` | What `scan_roots` reports for a project, for one known folder ("Refresh") |
| `launch_editor(path, editorId)` / `launch_terminal(path, terminalId)` / `reveal_path(path)` | Hand-off |
| `apps_list()` | Known and custom editors and terminals, and whether each is installed |
| `apps_add_custom(kind, label, args)` / `apps_remove_custom(id)` | Adding opens a native file picker, then a native confirmation; returns `false` if either is cancelled |
| `data_folder()` / `data_folder_reveal()` | DevLab's data folder |
| `data_reset()` | Forgets the scan roots, custom programs, trusted repositories and where the library is (its folder stays), and turns off the shortcut, the tray icon and watching. `src/db/reset.ts` empties the database first |

**Phase 2 commands so far.** Each takes a project folder and a `/`-separated path inside it, checked by `files::in_project` ([ADR-0007](decisions/0007-security-model.md) §9):

| Command | Purpose |
|---|---|
| `files_list(project, folder)` | `{ entries: { name, kind, ignored }[], total }`: folders first, at most 2,000 entries, never `.git` |
| `files_open(project, file)` | Size, date and content: `text` (up to 1 MB), `image` (up to 10 MB, base64), `folder`, `binary` or `tooLarge` |
| `files_reveal(project, file)` | Shows it in Explorer or Finder |
| `files_save(project, file, text, expected)` | Saves text that uses `\n`; the file keeps its line endings and BOM. `expected` is the version from `files_open` or the last save: `CONFLICT` if the file changed or is gone. `null` overwrites or creates it (ask first) |
| `files_create(project, folder, name, kind)` | Creates an empty file or a folder and returns its path; `CONFLICT` if the name is taken |
| `files_rename(project, path, name)` | Renames in the same folder and returns the new path; `CONFLICT` if the name is taken |
| `files_contents(project, path)` | Counts what would be deleted (up to 10,000 items), and whether it contains a repository |
| `files_trash(project, path)` | Moves it to the Recycle Bin or Trash, or fails; never deletes for good |
| `files_set_unsaved(file)` | The file with unsaved changes, or `null`, so that closing the window asks first |

For text, `files_open` also returns the `version`, and `locked`: why the file can't be edited (`type`, `mixedLineEndings`, `readOnly`), or `null`.

**Unsaved changes** are in `lib/stores/draft.ts`, not in the editor, because a refresh or a missing folder can close the editor. They are only kept in memory, as they can come from an `.env` file. There is at most one draft. `UnsavedGuard` asks before every navigation away from it. Rust asks before the window closes, in a native dialog (`unsaved.rs`), so that still works if the webview doesn't respond. "Quit" in the menu closes the window, so it asks too.

**Git changes.** Paths are relative to the project. The first two only read, and run nothing from the repository. The next three fail with `NOT_TRUSTED` until the user trusts it ([ADR-0008](decisions/0008-git-writes.md)):

| Command | Purpose |
|---|---|
| `git_changes(project)` | Up to 5,000 changes and their total, the branch, the operation in progress, the name and email for commits, and whether the repository is trusted |
| `git_diff(project, path, original, staged)` | One file's diff as `{ text, truncated }`, up to 1 MB. New files have none, so the tab uses `files_open` |
| `git_stage(project, paths)` / `git_unstage(project, paths)` | Checks first that every path is still such a change. Otherwise, nothing happens. At most 2 minutes |
| `git_commit(project, subject, body)` | Commits what is staged and returns the short hash. At most 10 minutes, because hooks run |
| `git_trust(project)` | Asks in a native dialog, and returns whether the repository is trusted now |
| `git_trusted_list()` / `git_untrust(path)` | Settings → Git |

Commit messages that aren't committed yet are in `lib/stores/commit.ts`, by project and only in memory. Closing DevLab doesn't ask about them.

**Remotes and branches.** `git_refs` only reads. All others except `git_cancel` need a trusted repository:

| Command | Purpose |
|---|---|
| `git_refs(project)` | The current branch, how it compares with the one it follows (as of the last fetch), where it would be pushed to, up to 2,000 branches, and why fetching, pulling or pushing isn't possible |
| `git_fetch(project)` | Only updates what git knows about the remote |
| `git_pull(project, branch)` | Fetches, then only fast-forwards: `upToDate` or `updated`. `CONFLICT` if both sides have new commits |
| `git_push(project, branch, first)` | Pushes only this branch, to the same name. `first` means that the user confirmed the first push, which also sets the upstream. `CONFLICT` if the remote has other commits |
| `git_cancel(project)` | Stops a fetch, pull (while it fetches) or push, which then fails with `CANCELLED` |
| `git_switch(project, reference, confirmed)` | Takes a full name from `git_refs`. A remote branch gets a local one that follows it. `confirmed` means that the user saw the uncommitted changes |
| `git_branch_create(project, name)` | Creates a branch from the current commit and switches to it |

Fetch, pull and push send `git://progress` events (`{ project, step, percent }`). Their state and any failure are in `lib/stores/gitSync.ts`, so leaving the Git tab doesn't hide them.

**History.** These only read, and need no trust. Hashes must be complete, because git also accepts options in their place, even through stdin:

| Command | Purpose |
|---|---|
| `git_history_start(project, all)` | The commits where the history starts now (the current one, or also every branch), and the names of up to 2,000 branches and tags |
| `git_log(project, start, skip)` | Up to 100 commits, each before its parents, and whether there are more |
| `git_commit_info(project, hash)` | The full message and up to 5,000 files, compared with the first parent |
| `git_commit_diff(project, hash, path, original)` | One file's diff, up to 1 MB |

The list belongs to fixed starting commits. Starting at `HEAD` would move every page when there is a new commit, and show some commits twice. A page never changes, so its query key (`gitObjects`) isn't part of the repository's: a refresh only reads the start and the names again, however many pages are loaded. If the start has changed, the list begins again with its first page. `core/git/graph.ts` works out the branch graph, and loading more commits never changes the rows above.

**Global shortcut, tray and file watching:**

| Command | Purpose |
|---|---|
| `desktop_state()` | The shortcut and why it doesn't work (if so), the tray icon, and whether DevLab keeps running |
| `desktop_set_shortcut(shortcut)` | `null` turns it off. It needs at least two modifiers. `CONFLICT` if it's taken: the old one then stays |
| `desktop_set_tray(tray, keepRunning)` | `keepRunning` needs the tray icon |
| `desktop_set_projects(projects)` | The pinned and recent projects in the tray menu. Choosing one sends `tray://open-project` with its id |
| `watch_start(project, skipDirs)` / `watch_stop(project)` | Watches the open project only. `watch://changed` says that something changed, but not what |

**The window (`desktop.rs`, `unsaved.rs`).** Only Rust uses the tray, the shortcut plugin and the watcher, so the capability file lists the core permissions one by one: `core:default` includes `core:tray`. Rust keeps the settings in `desktop.json`, because they apply before the webview has loaded.
- Closing hides the window only if "Keep running in the tray" is on and the tray icon really exists. Otherwise, nobody could get the window back. Unsaved changes still ask first.
- "Quit" in the menu or the tray always quits. It shows a hidden window first if it has to ask about unsaved changes.
- The window state plugin doesn't save whether the window is visible, so DevLab always starts with a visible window.
- On Windows, starting DevLab again shows the running window (`tauri-plugin-single-instance`). Two copies would overwrite each other's data. This also applies to `pnpm tauri dev`, because it uses the same data: quit the installed DevLab first. On macOS, the system does this, and a click on the Dock icon shows the window.

**File watching (`watch.rs`).** It reports after half a second of quiet, or after 5 seconds at the latest, with at least 2 seconds between reports. Skipped folders don't count, and neither do files ignored by git (with over 1,000 changed files, git isn't asked). In `.git`, only the state counts (such as `HEAD`, `index` and `refs`). DevLab's own reading changes nothing there, so a refresh never causes another one. The webview starts and stops watching in order, and only if "Refresh in the background" is on.

Known limits:
- Skipped folders are found by name, so changes in a tracked folder called `build` only show up on focus. So do changes to the git data of linked worktrees and submodules, which is outside the folder.
- Some network drives don't report changes. The refresh on focus still works.

**AI context (Phase 3):**

| Command | Purpose |
|---|---|
| `context_find(project, patterns, skipDirs)` | The AI context files of one project, as `{ files: { path, pattern, sizeBytes, modifiedMs }[], incomplete }`. `pattern` is the index of the first pattern that fits. It returns no contents, at most 500 files, and nothing called `.git`, and it never follows links |

## Git integration ([ADR-0003](decisions/0003-system-git-cli.md))
- Uses the **system `git`** command: `git -C <path> …` with arguments passed as an array (never through a shell).
- It runs with `GIT_TERMINAL_PROMPT=0` and `GCM_INTERACTIVE=never`, plus a timeout, so it never hangs waiting for a password. Authentication failures come back as `GIT_FAILED` with a hand-off hint.
- Output is parsed from machine-readable formats (`status --porcelain=v2 --branch`, `log --format=` with separators).
- If `git` is missing, the app detects that at startup and turns git features off with a banner.

**Running git safely (`src-tauri/src/git.rs`).** DevLab runs git on its own in every project, including ones the user only downloaded, and a repository's config can make even `git status` run programs. **Every git call must go through this module.** It:
- drops inherited `GIT_*` variables, except the ones that say where the user's git setup is;
- turns off `core.fsmonitor`, hooks and signature checks;
- turns off every filter driver (`filter.*`) that isn't in the user's own (global or system) config. Overrides are passed as `GIT_CONFIG_KEY_n` / `GIT_CONFIG_VALUE_n`: `-c key=value` splits at the first `=`, so a filter named `a=b` would get around it;
- blocks prompts, index locks, fetching missing objects and every transport protocol;
- doesn't run `git status` inside submodules;
- doesn't search above the project folder (`GIT_CEILING_DIRECTORIES`), and refuses a repository whose working folder is somewhere else (`core.worktree`);
- removes credentials from remote URLs and error messages before they leave Rust;
- limits the time and the output of each call.

`git::ignored` sends names through stdin with `./` in front of each. This way, no name can act as an option or as special path syntax (`check-ignore` doesn't support `--literal-pathspecs`).

The tests run real attacks and check that plain git falls for them.

**Writing (`git/write.rs`, [ADR-0008](decisions/0008-git-writes.md)).** Writes only run when the user asks, and only in a trusted repository: each one needs a `Trusted` value, which only `TrustedRepos::check` creates. The list is in `trusted-repos.json`, next to `roots.json`. Hooks, filters and signing run as in a terminal, because turning off filters would store the wrong content. There are still no prompts, editors or inherited `GIT_*` variables. Only one write runs at a time in each repository. Reading stays the same in trusted repositories.

**Remotes and branches (`git/refs.rs`, `git/sync.rs`).** Git's defaults and a repository's settings can lose work. `refs.rs` refuses what can't be turned off, and `sync.rs` turns off the rest ([ADR-0008](decisions/0008-git-writes.md) §10). Only `https` and `ssh` are allowed. Git, its password helpers and SSH can't ask for anything: they fail instead.

**History (`git/history.rs`).** `git show` runs the repository's text converters, and `log.showSignature` makes `git log` run its signature program. DevLab uses `diff-tree` with `--no-ext-diff` and `--no-textconv`, and never checks signatures. Paths are only compared with names in the commit, and never used on the disk.

**Stopping git (`git/process.rs`).** On Windows, `cmd\git.exe` is a wrapper. Stopping only the wrapper lets the real git go on, so a cancelled push still reached the remote. Writes and network commands therefore run in their own job (Windows) or process group (macOS), and stopping them stops everything in it. When git finishes normally, programs it left running (such as `gpg-agent`) aren't stopped. Reads don't use a job: on Windows, it doubled the time of each call, from 48 to 95 ms.

Known limits:
- When a read takes too long on Windows, the real git may go on for a while. It can't change anything.
- If filters are set up in a repository's own config (`git lfs install --local`), some unchanged files can show as changed.
- Git still reads the repository's config and the files it refers to (`include.path`, `core.excludesFile`, a `.git` file that points elsewhere), and these can be outside the scan roots or on a network share. Any git tool does the same.

## AI context library (Phase 3, [ADR-0005](decisions/0005-ai-library-git-repo.md))

**Library layout on disk** (a git repo):
```
devlab-library/
├── .gitattributes                   # the same line endings on every computer
├── library.json                     # { version, name, description }
├── items/<type>/<slug>/
│   ├── item.json                    # { id, type, name, description, tags, targets[], placeholders[] }
│   └── <files…>                     # e.g. CLAUDE.md, rules/*.mdc
└── kits/<slug>.json                 # { id, name, description, items: [{ itemId, file, targetPath }] }
```

**Manifest written into tracked projects** — `.devlab/kit.json`:
```json
{
  "version": 1,
  "library": { "name": "my-library", "remote": "https://github.com/me/devlab-library.git" },
  "kits": ["react-tailwind"],
  "files": [
    {
      "itemId": "rules/claude-react",
      "file": "CLAUDE.md",
      "kit": "react-tailwind",
      "targetPath": "CLAUDE.md",
      "mode": "track",
      "sourceCommit": "a1b2c3d…",
      "appliedHash": "sha256:…"
    }
  ]
}
```

`sourceCommit` is the full hash, or `null` if the library's file wasn't exactly as committed. `appliedHash` is of the library's text with the project's placeholders, as it was applied ([ADR-0010](decisions/0010-applying-kits.md) §6).

**Drift states.** Compare three hashes: the hash when applied, the current file's hash, and the current library item rendered with this project's placeholders.

| Local file changed? | Library changed? | State |
|---|---|---|
| no | no | `in-sync` |
| no | yes | `update-available` |
| yes | no | `local-changes` |
| yes | yes | `diverged` (overwrite, skip or merge by hand, with both side by side) |

If both texts are the same now, the state is always `in-sync`. `missing` means that the project doesn't have the file any more, and `unknown` that it can't be compared.

**Finding files (M15).** `core/context/patterns.ts` has the patterns and their types, and `core/context/find.ts` combines the projects and lists the files of a nested project only once. Rust (`context.rs`) checks the patterns, walks one project and says which pattern each file fits, so only one place decides that. Only folders that can contain a match are read. The results stay in memory (TanStack Query). Previews use `files_open`, like the Files tab, and MCP settings are only read when the user asks.

**Comparing (M16).** `core/context/compare.ts` reads the files with `files_open`, which never follows links, and groups the same normalized contents. `core/context/similar.ts` then groups similar ones by their lines (Jaccard ≥ 0.8) around main versions. It only compares files that share one of their rarest lines ("prefix filtering"). Tests check that the result is the same as comparing with every main version. A checkpoint lets the page draw about every 12 ms, and stops the work when the query is cancelled. `core/context/lineDiff.ts` compares two texts line by line (Myers), with a limit of 2,000 differences.

**The library (M17, [ADR-0009](decisions/0009-library-folder.md)).** Rust keeps the folder's path in `library.json` in the app data folder (`{ version, folder }`), and checks the folder again for every command. It's not a scan root: the commands for projects refuse its path. Paths in the commands below start with `items/`, and go through the same checks as the Files tab (`files.rs`, `file_edits.rs`).

| Command | Purpose |
|---|---|
| `library_state()` | Its path, name, description, and why it can't be used now. `null` if there is none |
| `library_create()` / `library_choose()` | Opens the native folder picker, then creates a library in an empty folder, or opens an existing one. `false` if cancelled |
| `library_forget()` / `library_reveal()` | Forgets where it is (the folder doesn't change), or shows it in Explorer or Finder |
| `library_items()` | Each item's type, folder, `item.json` with its version, and files. `incomplete` if there are more than 2,000 |
| `library_open(path)` | Like `files_open` |
| `library_save(path, text, expected)` | Like `files_save`, but only for the allowed types, and it never overwrites another version |
| `library_add(item)` | Writes `item.json` and one file to a temporary folder, then renames it. `CONFLICT` if the name is taken |
| `library_trash(type, slug)` | Moves an item to the Recycle Bin or Trash |
| `library_history(path)` / `library_diff(hash, path)` | The last 100 commits that changed a file, and what one of them changed. Nothing from the repository runs |
| `library_remote()` | The address of `origin` without credentials, and why it can't be set, or `null` |
| `library_set_remote(url)` | Checks the address, then asks in a native dialog. `false` if cancelled. Needs trust (`git/remote.rs`) |

**Syncing (M18).** The webview sends `library` as the `project` of the git commands, `files_open`, `launch_editor` and `launch_terminal`. Only their `work_dir` (`commands/mod.rs`) gives that name a meaning: the saved library folder, checked as always. Commands that write project files use `project_dir`, which refuses it. `GitRepository` is the part of the Git tab that works with any repository. `core/library/commitCheck.ts` checks what a commit would add. It runs inside the commit action, so nothing else in DevLab changes the repository meanwhile. Choosing another library removes everything that is cached under the name `library`.

`core/library/item.ts` checks `item.json`. It keeps fields that it doesn't know. `core/library/secrets.ts` is the secret check. `ItemDialog` runs it on exactly the text and details that it then saves, and a confirmation only counts for that content. Unsaved changes in the dialog use the same question as the Files tab when the window closes (`files_set_unsaved`).

**Kits (M19, [ADR-0010](decisions/0010-applying-kits.md)).** `core/kits/` has the rules: `kit.ts` (the format), `targets.ts` (where kits may write), `render.ts` (placeholders), `plan.ts` (what would happen), `apply.ts` (the steps, with all I/O passed in) and `manifest.ts`. Rust decides where files can be written (`apply.rs`) and reads the kits (`library/kits.rs`):

| Command | Purpose |
|---|---|
| `kits_list()` | Each kit's name, content and version, at most 500 |
| `kits_save(slug, json, expected)` / `kits_trash(slug)` | Saves a kit that is at `expected`, or creates a new one with `null`. Deleting uses the Recycle Bin or Trash |
| `kits_sources(paths)` | The last commit of each library file, or `null` if it isn't exactly as committed. Runs nothing from the repository |
| `kits_apply(project, files)` | Checks all files, then writes them one by one. Returns what was written, and the first one that failed |
| `kits_save_manifest(project, text, expected)` | Saves `.devlab/kit.json`. With `null`, it must not exist yet |

The last two only work in projects, never in the library. The preview isn't part of the library's query keys, so a refresh never changes what is being confirmed.

**Drift (M20, [ADR-0010](decisions/0010-applying-kits.md) §8).** `core/kits/drift.ts` compares the tracked files, up to 8 at a time, and only keeps their states. It adds no Rust commands: it uses `files_open` and `library_open`, and `targets.ts` checks each path of the manifest before anything is read. `updateKit` turns files into a kit that is only in memory, and `apply.ts` applies it, so updates have the same checks. `kitOf` keeps each file's own kit. The AI Context tab is `features/library/context/`. The projects feature imports it from the library's `index.ts`.

## Creating projects (Phase 4, [ADR-0011](decisions/0011-running-scaffolding-tools.md))
`src-tauri/src/scaffold/` has everything about specific tools, including the names that are shown. TypeScript only shows what it gets.

**Finding tools (M21).** `tools_list()` takes nothing from the webview. It returns each tool's name, purpose, path, version, and `found`, `notFound` or `problem`. It looks in absolute folders on the PATH, and then in the usual ones. It only accepts real programs, and none in a scan root or the library, also not through links. Besides `git --version`, only `node --version` and `dotnet --version` run. npm's version comes from its `package.json`, and `cargo` is never run. Settings → New projects shows the result.

**Creating them (M22 to M32).** The webview sends the ids of the choices, a root id, a folder, a name, and which basic files to add. Only one creation can run at a time.

| Command | Purpose |
|---|---|
| `scaffold_catalog()` | Categories with their "No …" cards, choices with their rules and basic files, presets, notes, and the tested sets with their short commands and files |
| `scaffold_plan(project)` | Checks everything and returns the new folder, the tool, every command, what is downloaded, the files that DevLab changes, creates or adds, the notes, and if the project can have its own repository. Changes nothing |
| `scaffold_create(project)` | Checks everything again. If a tool or template is downloaded, asks in a native dialog and then checks once more. Runs the tool or copies the template, and moves the result into place. Returns the path and which basic files came from the tool, or the error and what is left. Sends `scaffold://output` for each line |
| `scaffold_cancel()` | Stops the tool and everything it started. `false` if nothing is being created |
| `scaffold_reveal_leftover(id)` / `scaffold_trash_leftover(id)` | Shows what a failed creation left, or moves it to the Recycle Bin or Trash. Only takes ids of private folders |

- `catalog.rs` has what can be chosen. `resolve` checks the ids from the webview against the rules and the tested sets, and returns the template. The preview's file lists are in `files/project-files.json`.
- `templates.rs` has the templates and their arguments, `steps.rs` decides what runs in which order, and `run.rs` runs it.
- `npm.rs` has the npm tools and template packages, and `npm/` their lockfiles, which are part of the program. It installs them with `npm ci` in `new-projects/npm-tools`. `npx` isn't used (see the ADR).
- `electron.rs` has the names that an Electron project can't have. electron-vite's starter (`@quick-start/create-electron`) creates it: it only copies files, and runs with `--skip`, so it asks nothing (M32).
- `expo.rs` copies a template package ([ADR-0013](decisions/0013-template-packages.md)). No code from it runs. Before that, `check_template` in `npm.rs` makes sure that npm installed nothing else.
- `code_tools.rs` has the add-ons for web projects, and since M32 for Tauri and Expo: ESLint, Prettier and Zod. Their new files are in `files/code-tools/`. It also says which projects can have Biome, which `create-next-app` sets up.
- `ui_libraries.rs` has the UI libraries for React: Material UI, Chakra UI, Mantine and shadcn/ui. Since M32, the first three also for Tauri with React. They come after the CSS framework's edits, and each one needs its own CSS framework. The files for shadcn/ui are in `files/ui-libraries/`. DevLab never runs shadcn's tool.
- `package_managers.rs` has the edits for pnpm and Yarn, which come last. DevLab never starts either of them. For projects with pnpm, it also has another `.prettierignore`.
- `notes.rs` has the notes: known problems with their tested fixes, and what is needed (ADR-0012 §4). They don't change what is created.
- `edits.rs` makes exact edits, can put in the project's name, and creates the add-ons' new files. It checks everything before it writes anything, and never replaces a file. `styles.rs` has the ones that add a CSS framework if the tool can't, and `expo.rs` the ones for Expo.
- `basics.rs` adds the README, `.gitignore`, `.editorconfig` and license. Their texts are in `files/`.
- `create.rs` checks names and folders, creates the private folder in `new-projects` in DevLab's local data, checks the result, and moves it into place.
- `running.rs` starts a program and stops everything it started. Git uses it too.
- The page is `features/new-project/`. It imports the new project with the same detection as a scan. Then it shows the library's files with the same preview as kits (`ApplyView`). `core/kits/compose.ts` turns the choices into one kit, only in memory, and `features/library/newProject/` reads the library for the form. This adds no Rust commands for the library. The page only opens the new project after the preview is gone, because the preview asks before it's left.

**Git and the editor (M25).** `git_init(project)` creates a repository in a project that isn't in one. It needs no trust, because nothing in the project runs or changes. It refuses scan roots, and folders that contain one. `core/git/firstCommit.ts` decides what the first commit has, and the page shows it before anything is staged. Staging and committing use the existing commands, which need a trusted repository. `useCommitCheck` checks for secrets, as in the library. `NewProjectSteps.tsx` has the order of the steps.

**Health (Phase 7, [SPEC-phase-7.md](SPEC-phase-7.md)).** `core/health/sizes.ts` turns stored sizes into rows: the largest first, with the reclaimable total and whether a size is old or incomplete. Rust measures (`health.rs`): it checks each project with `project_dir` and each build folder to be a real folder inside it, and counts links and junctions without following them. The page is `features/health/`. Measuring only starts with a click. Its Cleanup view (M35) filters build folders with `core/health/cleanup.ts`, asks Rust to check the checked ones, shows the confirmation with every folder that moves and every one that stays, and measures the cleaned projects again afterwards. Its Triage view (M37, the one the page opens on) uses `core/health/triage.ts`: findings from the stored git summary (what exists only here), a bucket from them and the activity status, and a score. It reads nothing new itself; the git facts come with the activity refresh, and summaries stored before M37 count as unknown. Archiving (M38) starts from a Triage row: `features/health/ArchiveDialog.tsx` marks the project in the database, or asks Rust to check and then move or zip it, and then records how and where (`db/projects.ts` → `archiveProject`, migration 7). A moved project gets its new path and scan root; a zipped one is also marked missing, because its folder is in the trash. The Dependencies view (M39) uses `core/health/dependencies.ts`: each project's runtimes from its providers, with a state from the support dates, and the stored checks (`db/dependencyChecks.ts`). A check runs only after the confirmation, one stack after another (`features/health/dependencyQueries.ts`): Rust runs the tool (`deps/`), the provider reads its output into a report, and the report is stored even when the check failed, with the tool's message. The Builds view (M40) uses `core/health/runs.ts`: each project's first stack that can run something (`StackProvider.runCommands`), whether its repository is trusted (`git_trusted_list`), and the stored runs (`db/projectRuns.ts`). "Build…" and "Test…" ask Rust what would run, show it in a confirmation, and then run exactly that (`features/health/runQueries.ts`); the output is streamed into a dialog with Stop, and the outcome is stored, also when the program couldn't start. Each project's page has a Health tab (M41): `features/health/ProjectHealth.tsx`, exported from the feature, shows that project's triage (with the score worked out), disk usage, cleanup, dependencies and builds, with the same hooks and confirmations as the page (`useRunFlow` is shared by the Builds view and the tab). `components/common/Panel.tsx` is the panel of the project page, shared by both features.

**Choosing a stack (Phase 5, [ADR-0012](decisions/0012-stack-builder.md)).** `core/stack/` decides which choices work together, and knows no specific stacks. `catalog.ts` has the types, and finds mistakes in a catalog. `selection.ts` says what is chosen, available or blocked, with the reasons, and what is wrong with a selection. `preview.ts` finds the tested set of a selection, and turns its files into a tree. `notes.ts` finds the notes of a selection, for the page. The confirmation shows the ones from Rust's plan. A "No …" card has no id: it's the `none` of its category, and only clears it. Rust has the catalog (`scaffold/catalog.rs`), and checks every selection again with the same rules, and then against the tested sets. The screen is in `features/new-project/`: `StackChoices`, `StackSummary`, `StackPreview` and `StackNotes`.

## Security model ([ADR-0007](decisions/0007-security-model.md))
1. **Path allowlist owned by Rust.** Allowed roots are stored by Rust in `roots.json` in the app data folder (`{ version, roots: [{ id, path }] }`, written atomically; a corrupt file is moved aside to `roots.json.corrupt`). A root can only be added through `roots_add()`, which opens the native folder picker. The webview cannot add one programmatically.
2. **Every path is checked:** canonicalized (resolving symlinks and `..`), then required to be inside an allowed root. Otherwise `NOT_ALLOWED`. The library folder is separate: its own commands use it, and a few others by the fixed name `library`, with the same checks (ADR-0009 §9).
3. **No general shell access.** Only specific commands with fixed programs: `git`, configured editor and terminal launchers, and (Phase 4) the scaffolding CLIs. Arguments are passed as arrays and never interpolated into a shell string.
4. **No permanent deletes.** Deletes go to the OS trash (`trash` crate). Bulk operations require a preview and confirmation.
5. **Webview hardening:** a strict CSP; the markdown renderer drops raw HTML and never loads images; web links open in the system browser through `link_open` (ADR-0007 §5).
6. **Secrets:** GitHub tokens live only in the OS keychain and are used only from Rust; they never reach the webview.
7. **Tauri capabilities:** the frontend gets only DevLab's own commands plus `sql:allow-select` / `sql:allow-execute`. It is **not** granted `sql:allow-load`: `load` joins its argument onto the app folder, so an absolute path would let the webview create a database anywhere. Only the preloaded `devlab.db` is usable. The dialog plugin is used from Rust only (`roots_add`, `project_locate` and `apps_add_custom`), so the webview cannot open pickers itself. The `fs` and `shell` plugins are **not** granted to the webview.
8. **File drops:** `dragDropEnabled` is off in `tauri.conf.json`, because Tauri's own handler blocks HTML5 drag and drop on Windows (needed to reorder workspaces). `src/main.tsx` therefore ignores dropped files, which would otherwise replace the app.

**Known gap:** with `execute` granted, a compromised webview could run SQLite `ATTACH DATABASE '<path>'`, which creates a file at an arbitrary path. The CSP (no remote scripts, no raw HTML) is the mitigation today. If that is not enough, replace the plugin's `execute`/`select` with DevLab Rust commands that open the database with attaching disabled (`SQLITE_LIMIT_ATTACHED = 0`).

## Platform notes
| Concern | Windows | macOS |
|---|---|---|
| Editors | The real `.exe` with the folder as its only argument: VS Code and Cursor (known places, or next to their `.cmd` on the PATH, which is never run), Visual Studio (through `vswhere`), Rider, WebStorm | `open -a <App> <dir>` |
| Terminals | Started in the folder, never with its path: Windows Terminal (`wt -d .`), PowerShell (7 if installed) and cmd in a new console | Terminal, iTerm, Warp (`open -a <App> <dir>`) |
| Reveal | `explorer /select,"<path>"` (Explorer needs exactly these quotes) | `open -R <path>` |
| Permissions | — | Folders under Documents/Desktop trigger a system permission prompt; onboarding explains this |
| Signing | Unsigned triggers SmartScreen; signing is needed only for public release | Unsigned needs right-click → Open; Developer ID + notarization for public release |

**Launching (`src-tauri/src/launch/`, [ADR-0007](decisions/0007-security-model.md) §7–8).** Rust has the list of known apps and looks for them again at every launch. Custom programs are in `apps.json`. The webview sends only a project path and an app id, never a program. `launch::plan` decides what to start without starting it, so tests can check the exact program, arguments and starting folder for dangerous folder names.

- Editors start in their own folder, so nothing is loaded from the project's folder. Terminals have to start in the project.
- TypeScript chooses the app (`core/apps.ts`): the project's editor, then the default, then the first one found. It skips any that aren't installed.

## Testing strategy
- **Core (TS):** unit tests for every provider against `tests/fixtures/projects/*` (`vite-react-ts`, `next-pnpm`, `fullstack`, `dotnet-sln`, `tauri-react`, `pnpm-monorepo`, `git-only-docs`, `nested-repos`; the Rust scanner test checks the same folders against `expected.json`). Also status rules, placeholder rendering and the drift table.
- **Rust:** unit tests for path containment (including symlink and `..` escape attempts), git output parsing, and scanner boundary rules on temp folders.
- **UI:** Testing Library for components; Playwright flows against `@tauri-apps/api/mocks`.
- **CI:** lint, typecheck, test and `tauri build` on `windows-latest` and `macos-latest`.
