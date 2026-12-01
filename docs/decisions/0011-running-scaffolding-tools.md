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
3. **npm tools run through Node.js itself, without a shell or a `.cmd` file** (changed in M23, see below). First, `node` runs the `npm-cli.js` that belongs to it, with `ci`, in DevLab's own folder for that tool. Then `node` runs the installed tool's own file. `npx` isn't used.
4. **Looking for tools changes nothing** (M21). Besides `git --version`, only `node --version` and `dotnet --version` run, in the program's own folder, with fixed arguments, without input, with a short time limit, and without first-run steps, telemetry, or variables that can load other code, such as `NODE_OPTIONS`. npm's version is read from its `package.json`. `cargo` is never run.
5. **Exact versions, never `latest`** (M23). Each npm tool has a lockfile in DevLab's code, with the exact version and checksum (SHA-512) of the tool and of every package that it needs. npm refuses anything else. So every update is a reviewed change. Install scripts are turned off, and DevLab doesn't install the new project's dependencies. Their versions are ranges that the tool or DevLab wrote, so installing them later can bring newer versions.
6. **A tool that downloads code asks first,** in a native dialog from Rust that shows the exact command. The webview can't answer it. Every creation also has a confirmation in the app, with everything that will run and be written.
7. **Names are limited:** lower-case letters, digits and single dashes, starting with a letter. So a name can't be an option, a path or several commands. Names that Windows reserves, such as `con` and `nul`, fit this rule, so they are refused as well (`check_name`).
8. **Nothing is overwritten.** The new folder must not exist, and its parent must be in a scan root, without links. A tool works in a new, empty folder in DevLab's own local data first, so settings in the scan roots can't affect it. `dotnet` also gets its own home folder there (`DOTNET_CLI_HOME`).
   - **This was tested with .NET SDK 11.0.100 on Windows (2026-12-01).** With a hostile `global.json` above the folder where `dotnet new` started, it couldn't run. With the tool in a neutral folder and only its output below that file, it worked. A `Directory.Build.props` above the output didn't run. `dotnet msbuild` ran that file in a control check.
   - **A scan root can contain DevLab's data,** for example if it's the whole user folder. So DevLab refuses to start if there's a `global.json` above the private folder. For npm tools, it refuses a `node_modules`, `angular.json` or `.angular.json` there (see below).
   - **The result is checked:** exactly one real folder, with no links, no special files and no git repository, and at most 5,000 files and folders and 200 MB.
   - **DevLab's own changes are made in the private folder too:** adding a CSS framework (M23) and the basic files (M24). Rust has all their text, except for a description and a name, which are one line each. The basic files never replace a file. The result is checked before and after these changes.
   - **Then it's copied** to a hidden folder next to its final place, which can be on another drive, and that folder is renamed. The final place is checked again before the copy and before the rename. So a project that isn't complete never has its final name. If another program takes the name in the same instant, nothing is replaced, except that on macOS, an empty folder could be.
   - After that, or if copying fails, DevLab removes only its own temporary copies of the files that it listed, one by one, and then the folders that are empty. Anything else stays. These aren't the user's files, so they don't go to the trash.
9. **Tools can be stopped, with everything they started** (as for git, ADR-0008 §11). Also after they succeed, whatever they left running is stopped. They have a time limit, and no input, so nothing waits for an answer that nobody can see. Their output is untrusted: it's shown as plain text without control characters, has a size limit, and isn't stored.
10. **What stays after a failure is never deleted for good.** DevLab shows where it is, and can move it to the trash after a confirmation.

## npm tools: what was tested (M23)
Tested on 2026-12-01 on Windows, with Node.js 26.7.0 and npm 11.19, without a network or with local servers, and with harmless planted packages:

- **`npx` can't be used.** The first version of this ADR chose `npx-cli.js` because it "needs no shell". That was wrong: npm's code starts the tool through `cmd` or `sh`, and puts the `node_modules/.bin` of every folder above on the PATH. `npx create-vite@9.3.4` also ran a planted package from a folder above. The exact version didn't help, because the planted package had the same one.
- **`npm ci` can use settings from above.** A `package.json` in its own folder is enough, unless a folder above is an npm workspace that includes it. Then npm asked the registry in that workspace's `.npmrc`. With `--no-workspaces` and `--no-global`, it only asked the user's own registry.
- **A `.npmrc` or `package.json` above is allowed,** because `npm ci` doesn't use it and the tools didn't in these tests. The user's own `~/.npmrc` is always above DevLab's data, so refusing it would stop many people from creating projects.
- **A `node_modules` above is refused.** The compiled part of `create-tauri-app` is an optional package, so npm succeeds without it. In a test without it, Node.js ran a planted one from above. `--include=optional` makes sure that the user's settings don't leave it out.
- **An `angular.json` or `.angular.json` above is refused.** The Angular CLI doesn't create a project below its settings. `ng new` always uses its own code, so a planted `@angular/cli` above didn't run.

**How they run:**
- npm runs with the user's own npm settings, but without variables that can change it, such as `npm_config_registry` and `NODE_OPTIONS`. The tool itself gets none of the user's variables, because they can contain secrets. It gets its own home folder, which it shares with DevLab's other npm tools. For both, the PATH only has the system's programs. This isn't a sandbox.
- The tool's folder can only contain DevLab's two files and npm's `node_modules`. Links and anything else, such as a `.npmrc`, are refused. `npm ci` installs everything again each time, so changes there don't last.
- **DevLab adds a CSS framework** if the tool can't, with exact edits. Each one has to match exactly once, or nothing is written and the project isn't created. The result is checked before and after these edits.
- Every version of Node.js that a tool doesn't support is refused before anything is downloaded.

## Consequences
- Tools get new versions only with a DevLab update.
- **A pinned version isn't a guarantee.** The tool still runs with the user's rights. A lockfile makes sure that everyone gets the same code, but not that this code is safe. The native question says so.
- **Changing a tool's version means new lockfiles and new tests** of its options, its edits and what it uses from the folders above.
- `pnpm`, `yarn`, `bun` and an installed Angular CLI aren't needed, and aren't used to create projects.
- On macOS, apps that aren't started from a terminal have a shorter PATH, and version managers such as nvm use folders that DevLab doesn't know. So a missing tool is shown as "Not found", never as "Not installed".
- The user's own npm settings still apply, such as a company's registry. npm asks it for the packages instead of npm's own, but the checksums still have to match. Settings in variables don't apply, such as `NODE_EXTRA_CA_CERTS`.
- **A new project isn't protected from the folders above it.** Opening, building or restoring it can use a `Directory.Build.props`, `global.json` or `.npmrc` there, like for any other project in that folder.
- Because `dotnet` has its own home folder, templates that the user installed aren't used. DevLab only offers the ones that are part of the SDK.
- What npm downloads stays in DevLab's data until the tool is used again, and in npm's own cache. If a scan root contains DevLab's data, the downloaded tool is also in that scan root. `npm ci` replaces it right before it runs.
- If DevLab is closed by force, a tool may go on, and its private folder or the hidden copy stays. DevLab doesn't clean these up later. Closing the window normally asks first.
