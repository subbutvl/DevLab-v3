# AGENTS.md — rules for AI coding agents in this repo

DevLab is a Tauri 2 desktop app (React 19 + TypeScript frontend, a small Rust system layer) for managing local development projects. Read these before writing code:
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): layout, data model, IPC, security.
- [docs/SPEC-phase-7.md](docs/SPEC-phase-7.md): what is being built now. [Phase 1](docs/SPEC-phase-1.md) to [Phase 5](docs/SPEC-phase-5.md): what is already built.
- [docs/DESIGN-SYSTEM.md](docs/DESIGN-SYSTEM.md): before any UI work.

## Current phase
**Phase 7: health and triage.** Phase 6 (GitHub) is on hold. Don't build features from later phases unless asked. If a task seems to need one, stop and ask.

## Commands
```bash
pnpm install
pnpm tauri dev        # run the app
pnpm dev              # frontend only, with mocked IPC
pnpm lint             # ESLint + Prettier check
pnpm typecheck        # tsc --noEmit
pnpm test             # Vitest
pnpm test:e2e         # Playwright (mocked IPC)
pnpm ui:add <name>    # add a shadcn component (never call the shadcn CLI directly)
cd src-tauri && cargo fmt --check && cargo clippy -- -D warnings && cargo test
```
Before saying a task is done: lint, typecheck and tests pass (and the Rust checks if `src-tauri/` changed).

## Where code goes
| Kind of code | Location | Rules |
|---|---|---|
| Domain logic (providers, scanning, status, kits, drift) | `src/core/` | **Pure TS.** No React, no `@tauri-apps/*` imports. I/O is passed in as functions. Unit-tested with fixtures. |
| IPC wrappers | `src/lib/ipc/` | The **only** place that calls `invoke()`. Every result is parsed with a zod schema. |
| Database | `src/db/` | The **only** place with SQL. Repositories + numbered migrations. Never edit a shipped migration; add a new one. |
| Features | `src/features/<name>/` | Components, hooks and TanStack Query hooks for one feature. Features don't import each other's internals. |
| Routes | `src/routes/` | Thin: compose features, no logic. |
| Shared components | `src/components/common/` | App components used by 2+ features. |
| shadcn components | `src/components/ui/` | Add via the shadcn CLI; keep edits small. |
| System access | `src-tauri/src/commands/` | Small, specific commands. Every path goes through `security::paths::ensure_allowed()`. |

## Non-negotiable rules
1. **Security** ([ADR-0007](docs/decisions/0007-security-model.md)):
   - Never add a general-purpose shell, exec or file command. Never grant the Tauri `shell` or `fs` plugin to the webview.
   - Every Rust command that touches a path must canonicalize it and check it against the allowlist.
   - Run processes with argument arrays, never a shell string.
   - Deletes go to the OS trash, never permanent removal.
   - No raw HTML in the markdown renderer.
2. **Never destructive without confirmation.** Any UI action that deletes, overwrites, moves or archives shows a confirmation listing what changes.
3. **Stack-agnostic core.** Code outside `src/core/providers/<stack>/` must not mention a specific stack (npm, dotnet, cargo…). Add capability to the `StackProvider` interface instead. The only exceptions are `src-tauri/src/scaffold/`, where Rust has the tools that create projects ([ADR-0011](docs/decisions/0011-running-scaffolding-tools.md)), `src-tauri/src/deps/`, where Rust has the commands that check dependencies ([ADR-0014](docs/decisions/0014-registry-checks.md)), and `src-tauri/src/runs/`, where Rust has the build and test commands ([ADR-0015](docs/decisions/0015-running-project-commands.md)).
4. **Git** uses the system `git` through `src-tauri/src/commands/git.rs`, with `GIT_TERMINAL_PROMPT=0` and a timeout. Never shell out to git from TS.
5. **Secrets** (tokens) never reach the webview, logs or SQLite.
6. **No placeholders shipped.** Unfinished UI is hidden, or disabled with a "Phase N" tooltip. No buttons that do nothing.
7. **No new dependencies** without a one-line reason in the PR description. A major framework or architecture change needs an ADR in `docs/decisions/`.

## TypeScript conventions
- `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`. No `any`; use `unknown` and narrow it. No `as` casts except right after zod parsing.
- Named exports only (except route files where the router requires otherwise). Import alias `@/` → `src/`.
- Components: function components, props interfaces named `<Component>Props`, one main component per file, files under ~250 lines (split otherwise).
- Server state through TanStack Query (query keys in `src/lib/queryKeys.ts`). UI state through Zustand or local state. No global React context for data.
- Errors: IPC errors are `AppError { code, message, detail? }`; show them with the shared `ErrorPanel`/toast helpers and never swallow them silently.
- Dates are ISO 8601 strings in data; format only in the UI (`src/lib/utils/format.ts`).
- Styling: Tailwind utilities and design tokens only. No hex or raw colors in components; semantic colors as listed in DESIGN-SYSTEM.md. Use `cn()` for conditional classes.

## Rust conventions
- `rustfmt` + `clippy -D warnings`. No `unwrap()`/`expect()` outside tests.
- Commands return `Result<T, AppError>`; `AppError` serializes to `{ code, message, detail }`.
- Long operations are `async`, send progress events (`<area>://progress`), and accept a cancellation token.
- Every command gets unit tests, especially path-containment escapes (`..`, symlinks, junctions, case differences).

## Testing
- New providers or core rules: add a fixture under `tests/fixtures/projects/<name>/` and a test with the expected `StackInfo`.
- Bug fixes come with a test that failed before the fix.
- UI components that hold logic get Testing Library tests; full flows get a Playwright test against mocked IPC.

## Git and commits
- Branch from `main`: `feat/…`, `fix/…`, `docs/…`, `chore/…`.
- Conventional commits: `feat(projects): add stack filter`.
- Small, focused commits. Don't commit generated build output, `.env` files or local databases.

## Docs
- Update the relevant doc when behavior differs from the spec (spec, architecture or design system), in the same change.
- Keep `docs/PRD.md` phase tables as the source of truth for scope.
