# ADR-0001: Tauri 2 desktop shell with a React frontend

- **Status:** Accepted
- **Date:** 2026-11-29

## Context
The V2 prototype was a browser app with an Express server. Everything it does is local (opening editors, deleting folders, reading the disk), so it needed a server running locally with an open API. DevLab must run on Windows and macOS, sit in the background all day, and feel native.

## Options
1. **Keep the web app plus a local server.** Simple, but needs a running server, has a weak security model and no native integrations.
2. **Electron.** Reuses the Node backend almost as-is. Large installer (~150 MB) and high memory use.
3. **Tauri 2.** Small installer (~10–20 MB), low memory, uses the OS webview, has a capability-based permission model, and official plugins (dialog, sql, global-shortcut, window-state, updater). The system layer is written in Rust.

## Decision
**Tauri 2 with a modern React frontend** (React 19, TypeScript, Vite, Tailwind 4, shadcn/ui, TanStack Router/Query/Table).

## Consequences
- A small, fast app suitable for running all day in the background.
- The backend's system access must be rewritten in Rust; kept small by [ADR-0002](0002-logic-in-typescript.md).
- Webview differences (WebView2 vs WKWebView) need testing on both platforms; CI builds on both.
- Code signing is required before any public release (not for personal use).
