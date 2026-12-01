# DevLab

A desktop control center for your local development projects. It finds every project on your machine across stacks (JS/TS, .NET, Tauri). It lets you browse, edit and run git on them without leaving the app. It keeps a central library of AI rules, specs and design systems that you can apply to any project, and it helps you decide what is still worth keeping.

DevLab is **not** a replacement for your file explorer, IDE or git host. It handles the common light actions itself and hands anything heavy to the real tool.

> Status: **All milestones of Phase 1 (M1 to M8), Phase 2 (M9 to M14), Phase 3 (M15 to M20) and Phase 4 (M21 to M25) are built. Phase 5 is in progress;** see [docs/SPEC-phase-5.md](docs/SPEC-phase-5.md) §7 for its milestones. Some acceptance checks still have to be done by hand ([Phase 1](docs/SPEC-phase-1.md) §12, [Phase 2](docs/SPEC-phase-2.md) §9, [Phase 3](docs/SPEC-phase-3.md) §8, [Phase 4](docs/SPEC-phase-4.md) §7).

## Platforms
- Windows 10/11
- macOS 13+

## Tech
Tauri 2 desktop shell · React 19 + TypeScript · Vite · Tailwind CSS 4 · shadcn/ui · TanStack Router / Query / Table · SQLite

## Documentation

| Doc | What it covers |
|---|---|
| [docs/VISION.md](docs/VISION.md) | Problem, audience, pillars, what DevLab is not |
| [docs/PRD.md](docs/PRD.md) | Features by pillar, v1 scope, phases, success criteria |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System design, stack providers, data model, IPC, security |
| [docs/SPEC-phase-1.md](docs/SPEC-phase-1.md) | Detailed spec for Phase 1 (foundation) |
| [docs/DESIGN-SYSTEM.md](docs/DESIGN-SYSTEM.md) | Visual language, tokens, components, interaction patterns |
| [docs/decisions/](docs/decisions/) | Architecture decision records (ADRs) |
| [docs/LEGACY-NOTES.md](docs/LEGACY-NOTES.md) | What was learned from the DevLab-V2 prototype |
| [AGENTS.md](AGENTS.md) | Rules for AI coding agents working in this repo |

## Development
Prerequisites: Node 24+ and pnpm 11 (`corepack enable`), the Rust stable toolchain, and the [Tauri 2 system prerequisites](https://v2.tauri.app/start/prerequisites/) (WebView2 on Windows, Xcode command line tools on macOS).

```bash
pnpm install
pnpm tauri dev      # run the desktop app
pnpm dev            # frontend only in a browser, with mocked IPC (http://localhost:1420)
```

Checks (CI runs the same on Windows and macOS):

```bash
pnpm lint && pnpm typecheck && pnpm test
pnpm exec playwright install chromium && pnpm test:e2e --project=chromium
cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test
```

See [AGENTS.md](AGENTS.md) for where code goes and the project rules.
