# ADR-0002: Domain logic in TypeScript, system access in a small Rust layer

- **Status:** Accepted
- **Date:** 2026-11-29

## Context
With Tauri, logic can live in Rust (the backend) or in TypeScript (the webview). The team is strongest in TypeScript, and the product wants many stack providers that are easy to add and test. System access, though, has to be safe and fast.

## Decision
- **Rust** provides small, typed, specific commands for system access: folder walking, scoped file reading and writing, git, launching apps, keychain, network calls that need secrets. It also enforces the path allowlist ([ADR-0007](0007-security-model.md)).
- **TypeScript** holds all domain logic in `src/core/`: stack providers, project assembly, activity and status rules, kit placeholders, manifests and drift. `core/` is pure: no React and no Tauri imports. It receives its I/O as injected functions, so it can be unit-tested with fixtures in Vitest.
- Rust does the heavy walking (fast), and TypeScript interprets the results (flexible).

## Consequences
- Adding a stack means adding a TS provider. No Rust changes unless a new kind of system access is needed.
- More IPC calls (e.g. reading manifest files one by one). This is acceptable; batch commands (`fs_read_text_many`) can be added if profiling shows a need.
- Every IPC result is validated with zod at the boundary, so a Rust/TS type mismatch fails loudly.
