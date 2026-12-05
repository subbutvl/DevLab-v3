# ADR-0015: Running a project's build or test command

- **Status:** Accepted
- **Date:** 2026-12-02

## Context
Phase 7 records the last build and the last test of a project. That means running the project's own command, such as `npm run build` or `dotnet test`, which runs the project's code. Until now, DevLab only ran fixed programs: git, editors and terminals, and the tools that create projects (ADR-0007, ADR-0011).

A project's code can do anything the user can. Opening a project in DevLab must never run it.

On 2026-12-02 the user chose: on click, in trusted projects only.

## Decision
1. **Only on click.** Never at startup, after a scan, or on a schedule.
2. **Only in trusted projects.** The same trust as for git hooks (Phase 4): the user marks a repository as trusted. A project without it can't run anything, and says how to trust it.
3. **Only the stack's known commands.** Rust has the list for each stack, such as the `build` and `test` scripts of `package.json` through the project's package manager, or `dotnet build` and `dotnet test`. The webview sends the project, the stack and which command, never a program or arguments. The confirmation shows exactly what runs, also what the script contains.
4. **Arguments as an array,** never through a shell (ADR-0007 §3). On Windows, package managers that are only `.cmd` files are started through their JavaScript file with `node`, as in ADR-0011.
5. **A timeout and a Stop button.** Stopping ends the whole process tree. The output is streamed to the page and kept, shortened if it's very long.
6. **The result is stored:** the command, when it ran, how long it took, the exit code, and the end of the output. The output stays on this computer and is never sent anywhere. Before it reaches the webview or the database, Rust hides what looks secret: the values of environment variables with secret names, known kinds of tokens, and passwords in URLs (amended in M40, after review).
7. **Every path is checked** (ADR-0007), and the command starts in the project's folder.

## Consequences
- Running a trusted project's build can change its files, such as `dist` or `bin`. That's what the user asked for, so there's no extra confirmation for it.
- A project's script can still start other programs. Trust is the only protection against that, as for git hooks, and the confirmation says so.
- Phase 8's script runner can build on this, with its own decision for other scripts.
