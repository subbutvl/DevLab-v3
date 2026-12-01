# ADR-0011: Running the tools that create projects

- **Status:** Accepted
- **Date:** 2026-12-01

## Context
The kick-starter (Phase 4) creates projects with the official tools, such as `create-vite` and `dotnet new`. Until now, DevLab only ran git, editors and terminals. These tools are different:

- **Some download code and run it.** `npx create-vite@latest` runs whatever was published last, so one stolen npm account would be enough to attack every user.
- **On Windows, `npm`, `npx`, `pnpm` and `ng` are `.cmd` files.** Windows runs these through `cmd`, which can treat parts of an argument as commands (ADR-0007 §8).
- **They read settings from the folders above.** A `.npmrc` can choose another registry, and a `global.json` another .NET SDK. Scan roots can contain downloaded projects.
- **Even a version check can have side effects.** `cargo` is often started through `rustup`, which can install a toolchain. `dotnet` has first-run steps.

## Decision
1. **Rust owns the list of tools and templates,** all in `src-tauri/src/scaffold/`. This is the only exception to the rule that only stack providers know specific stacks. Rust also sends the names that are shown. The webview only sends the id of a template, options from fixed lists, a name, and a folder in a scan root. It never sends a program, argument, version or environment variable.
2. **Only real programs run, by their absolute path:** on Windows only `.exe` files, never `.cmd`, `.bat` or `.ps1`. On macOS, files that start with `#!` don't count either, because some version managers use such scripts with a tool's name. Programs are found in known places and in absolute folders on the PATH. A program in a scan root or the library is never used, because anything that changes a project could replace it.
3. **npm tools run through Node.js itself:** `node` with the `npx-cli.js` that belongs to it. This needs no shell and no `.cmd` file.
4. **Looking for tools changes nothing** (M21). Besides `git --version`, only `node --version` and `dotnet --version` run, in the program's own folder, with fixed arguments, without input, with a short time limit, and without first-run steps, telemetry, or variables that can load other code, such as `NODE_OPTIONS`. npm's version is read from its `package.json`. `cargo` is never run.
5. **Exact versions, never `latest`** (M23). Each npm tool has one version in DevLab's code, so updating it is a reviewed change. The packages that it depends on can still be newer. Install scripts are turned off, and DevLab doesn't install the new project's dependencies.
6. **A tool that downloads code asks first,** in a native dialog from Rust that shows the exact command. The webview can't answer it. Every creation also has a confirmation in the app, with everything that will run and be written.
7. **Names are limited:** lower-case letters, digits and single dashes, starting with a letter. So a name can't be an option, a path or several commands. Names that Windows reserves, such as `con` and `nul`, fit this rule, so they are refused as well (`check_name`).
8. **Nothing is overwritten.** The new folder must not exist, and its parent must be in a scan root, without links. A tool works in a new, empty folder first, and the result is only moved into place if it succeeded. That folder must be somewhere that settings in the scan roots can't affect. M22 decides where, and tests it with hostile `.npmrc`, `global.json` and `Directory.Build.props` files.
9. **Tools can be stopped, with everything they started** (as for git, ADR-0008 §11). They have a time limit, and no input, so nothing waits for an answer that nobody can see. Their output is untrusted: it's shown as plain text without control characters, has a size limit, and isn't stored.
10. **What stays after a failure is never deleted for good.** DevLab shows where it is, and can move it to the trash after a confirmation.

## Consequences
- Tools get new versions only with a DevLab update.
- **A pinned version isn't a guarantee.** The tool still runs with the user's rights, and its dependencies can change. The native question says so.
- `pnpm`, `yarn`, `bun` and an installed Angular CLI aren't needed, and aren't used to create projects.
- On macOS, apps that aren't started from a terminal have a shorter PATH, and version managers such as nvm use folders that DevLab doesn't know. So a missing tool is shown as "Not found", never as "Not installed".
- The user's own npm settings still apply, such as a company's registry.
