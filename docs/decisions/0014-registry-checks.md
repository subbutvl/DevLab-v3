# ADR-0014: Checking dependencies against package registries

- **Status:** Accepted
- **Date:** 2026-12-02

## Context
Phase 7 shows outdated and vulnerable packages. The tools that know this, such as `npm outdated`, `npm audit` and `dotnet list package --outdated --vulnerable`, ask the public registries (npm, NuGet). They send the project's package names and versions to do that.

Until now, DevLab itself only talks to GitHub (PRD → Privacy), and git to the user's remotes. Creating a project can download its tool after a native question (ADR-0011).

On 2026-12-02 the user chose: allowed, but only when asked each time.

## Decision
1. **Only on click, never in the background.** A check is for one project, or for several that the user selects. There's no schedule and no check at startup.
2. **A confirmation first,** which names the registry and says what is sent: the names and versions of the project's packages. It also says which program runs.
3. **Rust has the list of commands,** one per stack, with fixed arguments as an array. The webview only sends the project and the stack. Every path is checked (ADR-0007).
4. **Read-only.** No command that installs, updates or fixes packages is used. If a tool would change a lockfile or `node_modules`, it isn't used.
5. **The project's own settings count,** such as a company's registry in `.npmrc`. DevLab doesn't change them, and the confirmation says that the registry can be another one.
6. **Results are stored** in SQLite with when they were checked. Old results are shown as old, never refreshed silently.
7. **Timeouts and cancelling,** as for git. A failed check shows the tool's message.

## Consequences
- The PRD's privacy rule gets this one exception. Nothing is sent without the user's click.
- Some tools run code of the project to answer, for example npm reading `.npmrc` or a workspace's config. These commands only run in the project's own folder, and only those that don't run the project's scripts are used. Each one is tried before it's added.
- Without the network, a check fails with a clear message, and the rest of DevLab works as before.
