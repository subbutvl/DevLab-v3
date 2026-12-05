# DevLab — Product Requirements

See [VISION.md](VISION.md) for the why. This document defines **what** gets built and **in what order**.

## Release scope
- **v1.0 = Phases 1–3:** foundation, files and git basics, AI context library.
- Phases 4–7 come after v1. They are described more loosely here and will be specified when they start.

Priority tags: **P0** = required for the phase, **P1** = should ship in the phase, **P2** = optional, can slip.

---

## Phase 1 — Foundation
Detailed spec: [SPEC-phase-1.md](SPEC-phase-1.md).

| # | Feature | Pri |
|---|---|---|
| 1.1 | Tauri desktop shell for Windows and macOS: app window, app menu, saved window size and position | P0 |
| 1.2 | First-run onboarding: pick scan roots with a native folder picker, scan, review, import into a workspace | P0 |
| 1.3 | **Multi-stack detection** through stack providers: JS/TS (Node), .NET, Tauri. A project can have several stacks | P0 |
| 1.4 | **Custom workspaces:** create, rename, reorder, delete, color; move projects between workspaces | P0 |
| 1.5 | Projects dashboard: table with search, filters (stack, framework, status, workspace), sorting, column visibility | P0 |
| 1.6 | Project detail page (Overview tab): metadata, stacks, scripts, dependencies, README preview | P0 |
| 1.7 | **Accurate activity:** last git commit date, or newest file time if the folder isn't a repo; status buckets based on it | P0 |
| 1.8 | Read-only git summary: is it a repo, branch, uncommitted-change count, has a remote, ahead/behind | P0 |
| 1.9 | Launch actions: open in editor, open terminal, reveal in Explorer/Finder, copy path | P0 |
| 1.10 | Settings: theme, editors, terminals, scan roots, scan depth, ignore patterns, default workspace | P0 |
| 1.11 | Rescan: manual rescan of all roots or one root; refresh one project; missing-folder detection | P0 |
| 1.12 | Favorites (star), pin to top, free-text notes, user tags | P1 |
| 1.13 | In-app command palette (Ctrl/Cmd+K): find a project, run an action | P1 |
| 1.14 | Build-folder presence indicators (`node_modules`, `bin/obj`, `target`) | P1 |

## Phase 2 — Files and git basics
Detailed spec: [SPEC-phase-2.md](SPEC-phase-2.md).

| # | Feature | Pri |
|---|---|---|
| 2.1 | **Files tab:** file tree that respects `.gitignore` and hides build folders by default; lazy-loaded | P0 |
| 2.2 | File preview: read-only code view with syntax highlighting, images, markdown rendering | P0 |
| 2.3 | Basic file operations: new file or folder, rename, delete to the OS trash | P0 |
| 2.4 | **Markdown editor:** split edit/preview for `.md`; also small text configs (`.env`, `.json`, `.yaml`, `.toml`) up to 1 MB; unsaved-change guard | P0 |
| 2.5 | **Git tab: changes:** changed files grouped staged/unstaged/untracked; stage and unstage; read-only diff view | P0 |
| 2.6 | Commit: message plus optional description; commit staged changes | P0 |
| 2.7 | Pull, push, fetch, with progress and a clear error when a hand-off is needed (conflict, auth failure) | P0 |
| 2.8 | Branches: list local and remote, switch, create; warn when there are uncommitted changes | P0 |
| 2.9 | **History:** paged commit list (message, author, date, files changed); commit detail with a read-only diff; simple branch graph | P0 |
| 2.10 | Hand-off: "Open in editor / terminal" offered whenever an operation can't be finished in-app | P0 |
| 2.11 | Global hotkey launcher: a fuzzy project search window that works when DevLab is in the background | P1 |
| 2.12 | System tray icon with recent and pinned projects | P2 |
| 2.13 | File watching: automatic refresh of the git summary and activity for open projects | P1 |

## Phase 3 — AI context library
Detailed spec: [SPEC-phase-3.md](SPEC-phase-3.md).

| # | Feature | Pri |
|---|---|---|
| 3.1 | **Library setup:** create or choose a local library folder, set up as a git repo; optional remote URL | P0 |
| 3.2 | Item types: `rules`, `spec-template`, `design-system`, `prompt`, `agent`, `mcp-config`, `other` | P0 |
| 3.3 | **Harvest:** find known AI context files across all imported projects (see the list below) and list them by type | P0 |
| 3.4 | Compare: group identical and near-identical files; side-by-side diff of two candidates | P0 |
| 3.5 | **Promote:** add a found file to the library with a name, type, tags and description; secret scan before saving | P0 |
| 3.6 | Library browser: list, search, view and edit items (markdown editor from 2.4); item history from git | P0 |
| 3.7 | **Kits:** named bundles of items, each with a target path and placeholders (`{{project.name}}`, `{{project.stack}}`, `{{project.description}}`) | P0 |
| 3.8 | **Apply kit** to a project: preview the files, resolve conflicts with existing files (skip, overwrite, merge by hand), choose copy or track mode | P0 |
| 3.9 | Manifest `.devlab/kit.json` in tracked projects, recording each item's source version and content hash | P0 |
| 3.10 | **Drift detection:** in sync / update available / changed locally / both changed; "update from library" with a diff preview | P0 |
| 3.11 | Library sync: commit library changes; pull and push the library remote | P1 |
| 3.12 | Per-project "AI Context" tab: shows the project's AI files, kit state and drift | P1 |

**AI context files to find (initial list):**
`CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, `.cursorrules`, `.cursor/rules/**/*.mdc`, `.github/copilot-instructions.md`, `.github/instructions/**/*.md`, `.windsurfrules`, `.claude/agents/**`, `.claude/commands/**`, `.claude/skills/**`, `.mcp.json`, `design-system.md` / `DESIGN-SYSTEM.md` (anywhere up to depth 3), `docs/specs/**`, `PRD.md`, `SPEC*.md`.

---

## Phase 4 — Kick-starter (post-v1)
Detailed spec: [SPEC-phase-4.md](SPEC-phase-4.md). Creating a GitHub repository and pushing to it (in step 5) need the sign-in from Phase 6.

A guided flow to create a new project:

1. Name, description, location (from the configured project roots), workspace.
2. Stack template: JS/TS (React, Vue, Svelte, Angular, Next.js, each with Tailwind, Bootstrap or no CSS framework), .NET (Web API, Blazor, console, class library), Tauri (React).
3. AI kit (from the library), design system, optional spec template.
4. Extras: README, `.gitignore` for the stack, license, `.editorconfig`.
5. Git: init, first commit, optionally create a GitHub repo (public or private) and push.
6. Import into the workspace, then open in the editor.

Scaffolding uses the official CLIs (`create-vite`, `ng new`, `dotnet new`, `create-tauri-app`) and streams their output to the UI.

## Phase 5 — Stack builder (post-v1)
Detailed spec: [SPEC-phase-5.md](SPEC-phase-5.md).

A visual way to choose the stack of a new project. It replaces the template list of Phase 4, and creates projects with the same safety rules ([ADR-0011](decisions/0011-running-scaffolding-tools.md)).

1. Cards in categories, with a summary of the choices, and a preview of the files and commands before anything is created. It starts with the templates of Phase 4.
2. Choices that don't work together can't be chosen together, and DevLab says why. It only offers combinations that were really created. They were also built, or have a note with a tested fix (M30).
3. Presets, and the user's own (M33).
4. More choices, added one by one:
   - Code tools: ESLint, Prettier, Biome and Zod (M29).
   - Package managers: npm, pnpm and Yarn (M30).
   - UI libraries for React: Material UI, shadcn/ui, Chakra UI and Mantine (M31).
   - Desktop and mobile: Electron with React, and .NET MAUI (M32). Code tools for Tauri and Expo, and UI libraries for Tauri (M32). Flutter later.
   - TanStack Start, Astro, and full-stack Next.js and Astro.
   - Add-ons and sign-in: PWA, AI SDK, dotenv and Clerk.
   - Design system and AI tools, when the user has sent the options.
   - Backend and database: Hono, Express or Fastify; SQLite or PostgreSQL; Drizzle or Prisma; an optional Docker Compose file.
   - Sign-in for the new project with Better Auth, and more options for .NET.
   - Mobile apps with Expo (M28).

Not at first: payments and hosted services, except Clerk with placeholders for its keys (they need accounts and secret keys), Cloudflare Workers, and Convex.

## Phase 6 — GitHub and library sync (post-v1, on hold)
On hold since 2026-12-02, at the user's request. Phase 7 comes first.

- GitHub sign-in with the device flow; token stored in the OS keychain. No token is pasted into DevLab.
- PR list for each project (open, merged, closed): title, author, status, checks, review state, links.
- Create a GitHub repo for a new or existing local project and push it.
- **Push back to the library:** turn a local change to a tracked kit file into a library update.
- Convert between rule formats: one rule rendered as CLAUDE.md, AGENTS.md, Cursor `.mdc` or Copilot instructions.

## Phase 7 — Health and triage (post-v1)
Detailed spec: [SPEC-phase-7.md](SPEC-phase-7.md). Dependency checks only run on click, after a confirmation ([ADR-0014](decisions/0014-registry-checks.md)). Build and test commands only run on click, in trusted projects ([ADR-0015](decisions/0015-running-project-commands.md)).

- Real disk sizes of projects and build folders; total space that can be reclaimed.
- Bulk cleanup of build folders (moved to the trash), with preview and filters (e.g. "stale for more than 90 days").
- Dependency health: outdated and vulnerable packages (`npm outdated/audit`, `dotnet list package --outdated --vulnerable`, `cargo` equivalents when installed); end-of-life runtime warnings.
- "Last build / last test" records (run the stack's build or test command and store the result).
- **Health score** and buckets: Active · Dormant · Abandoned but safe to archive · **At risk** (uncommitted or unpushed work, no remote).
- Archive actions: mark archived, move to an archive folder, or zip and move. Never automatic.
- Each project's page shows its own health (triage with the score explained, disk usage, cleanup, dependencies, builds), and every stack builder choice has an icon (M41, added after use).

## Phase 8 — Extras (post-v1)
Script runner with logs and port detection · analytics (activity heatmap, stack breakdown) · AI-drafted specs and README summaries · GitLab and Azure DevOps · more stacks (Python, Go, Rust, Java) · settings sync across machines.

---

## Non-functional requirements
| Area | Requirement |
|---|---|
| Performance | Scanning 500 projects across 3 roots in under 10 s on an SSD; the dashboard handles 1,000+ projects with no visible lag (virtualized table) |
| Startup | Cold start to an interactive dashboard in under 2 s (cached data first, then refresh in the background) |
| Size | Installer under 20 MB |
| Safety | No permanent deletes from the UI; all file-system access limited to user-added roots; confirmation for every destructive action |
| Privacy | No telemetry in v1. Network calls by DevLab itself only to GitHub (Phase 6), and by git to the remotes of the user's projects and library. Creating a project can download its tool, after a native question. A dependency check asks a package registry, only on click after a confirmation (ADR-0014) |
| Accessibility | Full keyboard navigation; visible focus; WCAG AA contrast in both themes |
| Reliability | Git and CLI commands have timeouts and can be cancelled, and never hang waiting for a password prompt |

## Success criteria for v1
- The author has imported all of their projects and uses DevLab daily to open them.
- Everyday git work (status, commit, pull, push) on the author's projects needs no other tool.
- The author's existing AI rules have been collected into a library, and at least one kit has been applied to three or more projects with drift tracked.

## Open questions
1. Should the device flow in Phase 6 use an OAuth App or a GitHub App? They give DevLab different permissions. Both need a registered app and its client ID.
2. Code-signing certificates (Apple Developer ID, Windows) — needed only for public release, not for personal use.
3. Should library item versions use git commit SHAs only, or also show semantic versions to the user?
