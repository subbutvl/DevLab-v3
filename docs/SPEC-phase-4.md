# Phase 4 Spec — Kick-starter

**Goal:** create a new project in one guided flow: its stack, AI kit, basic files and git repository, imported and ready to open.

Covers steps 1 to 6 of Phase 4 in the [PRD](PRD.md). Read [ADR-0007](decisions/0007-security-model.md), [ADR-0008](decisions/0008-git-writes.md), [ADR-0010](decisions/0010-applying-kits.md) and [ADR-0011](decisions/0011-running-scaffolding-tools.md) first.

## Out of scope for Phase 4
GitHub sign-in, and creating a GitHub repository or pushing to it (part of step 5 in the PRD, but it needs the sign-in from Phase 6). Installing tools, SDKs or dependencies, the user's own templates or commands, and running or building the new project.

---

## 1. Safety rules
These apply to every milestone. Each one needs tests that try to break it.

1. **The webview never chooses what runs** (ADR-0011 §1 to §3). Rust has the tools, templates, versions and arguments. No shell, and no `.cmd`, `.bat` or `.ps1` file, is ever used.
2. **Looking for tools changes nothing** (ADR-0011 §4).
3. **Only exact versions run,** and a tool that downloads code asks first in a native dialog (ADR-0011 §5 and §6).
4. **Nothing is overwritten.** The new folder must not exist, its parent must be in a scan root, and links are never followed (ADR-0011 §7 and §8).
5. **Files in other projects can't change what a tool does** (ADR-0011 §8).
6. **Tools can be stopped,** have a time limit and no input, and their output is untrusted text (ADR-0011 §9).
7. **Failures are never hidden.** DevLab says what happened and what is left. It never deletes that for good (ADR-0011 §10).
8. **Kits and git keep their own rules** (ADR-0008 and ADR-0010).

## 2. Finding tools (M21, read-only)
- **Settings → New projects** lists the tools that new projects can need, with where each one was found (except git):

| Tool | Version | Used for |
|---|---|---|
| Node.js | From `node --version` | JavaScript, TypeScript and Tauri projects |
| npm | From the `package.json` of the npm that belongs to Node.js | Downloading the tools for those projects |
| .NET SDK | From `dotnet --version` | .NET projects |
| Rust (`cargo`) | Not shown, because it isn't run | Building Tauri projects. It isn't needed to create them |
| Git | From `git --version`, as elsewhere in DevLab | The new project's repository |

- **Each tool is** "Found", "Not found", or "Can't be used" if its version can't be read, with the reason. A missing tool is never called "not installed", because it can be in a folder that DevLab doesn't know.
- **.NET without an SDK** (only a runtime) counts as a version that couldn't be read, because it can't create projects.
- The list is read when the section opens, and with "Check again". Nothing is downloaded, installed or changed.

## 3. .NET projects (M22)
[ADR-0011](decisions/0011-running-scaffolding-tools.md) §7 to §10 has the rules for names, folders, output and what is left.

- **New project…** on the Projects page opens a form with the name, scan root, an optional folder in it, workspace and template. Templates: Web API, Blazor, console and class library. They are part of the SDK, and `dotnet new` runs with `--no-restore` and `--no-update-check`, so DevLab doesn't ask for any download.
- **The name** has up to 50 lower-case letters, digits and single dashes, starts with a letter, and doesn't end with a dash. Names that Windows reserves are refused. Problems are shown while typing.
- **The folder** has to exist in the scan root, without links. The new folder can't exist yet.
- **Continue…** checks everything in Rust, without changing anything. The confirmation shows the new folder, the exact command and the tool's version. Cancel has the focus. Everything is checked again before the tool starts, and the folder once more after it.
- **While it's created,** the page shows the tool's output as plain text, with up to 2,000 lines of 500 characters each. Cancel stops the tool and everything it started. The time limit is 5 minutes. Leaving the page and closing the window ask first. "Stop" stays on the page, to show what is left. Copying the result into place can't be cancelled. Only one project can be created at a time.
- **After it worked,** DevLab detects the project like in a scan, adds it to the workspace, and opens its page. If only that fails, the page says that the project was created, and where. "Try to add it again" doesn't create it twice.
- **If it wasn't created,** the page says why, and that nothing was added to the chosen folder. What the tool left can be shown in Explorer or Finder, or moved to the trash after a confirmation. An empty private folder is removed. The form keeps what was typed.
- Dependencies aren't restored or installed, and the new project isn't built or run.

## 4. JavaScript, TypeScript and Tauri projects (M23)
[ADR-0011](decisions/0011-running-scaffolding-tools.md) has the safety rules, and why DevLab doesn't use `npx`.

| Template | Tool | Node.js |
|---|---|---|
| React, Vue and Svelte (TypeScript) | `create-vite` 9.3.4 | 20.19+, 22.12+ or newer |
| Angular | Angular CLI 22.3.0 | 22.22.3+, 24.15+, 26+ or newer |
| Next.js (TypeScript, app folder, ESLint) | `create-next-app` 16.4.6 | 20.9+ or newer |
| Tauri with React (TypeScript) | `create-tauri-app` 4.7.5 | 20+ |

"Or newer" means every major version after the last one in the list. Test versions, such as nightly builds, aren't supported.

- **CSS framework:** all except Tauri offer none, Tailwind or Bootstrap. Next.js and Angular add Tailwind themselves. DevLab adds Tailwind to the Vite templates, and Bootstrap to all five. It only adds Bootstrap's CSS, not its JavaScript. The projects' own sample pages stay as they are.
- **The confirmation** also shows every command, what is downloaded, and the files that DevLab changes for the CSS framework. Then a native dialog from Rust asks before each download and shows the exact commands. After it's answered, everything is checked again. If the commands changed, nothing starts. If it's cancelled, nothing is downloaded or created.
- **Then** `npm ci` installs the tool from DevLab's lockfile, and `node` runs the tool's own file. Both have the limits in §3, and 5 minutes each. Nothing in the project is installed, built or run, and no git repository is created.
- **A Tauri app** gets the identifier `com.example.<name>`. Change it before publishing the app. Building it needs Rust, but creating it doesn't.
- **Tests:** CI needs no network. `cargo test creates_every_npm_project -- --ignored` downloads the tools and creates all 16 npm projects. Run it, and build the projects, after changing a tool's version or an edit.

## 5. AI kit and basic files (M24)
**Basic files** are part of the form. Each template only offers the ones that its tool doesn't create. Rust has these lists, and checks them again:

| Templates | Files that DevLab can add |
|---|---|
| .NET | README, `.gitignore`, `.editorconfig` and license |
| React, Vue, Svelte, Next.js and Tauri | `.editorconfig` and license |
| Angular | License |

- **Choices:** all are on at first, except the license. The README has the project's name, and a description if there is one. The description is only used there: DevLab reads the description of a project from its files, like for every other project. The license is none, MIT or Apache 2.0. MIT needs a name, and uses the current year. Apache 2.0 is the official text, unchanged. Choices are kept when another template is chosen.
- **Writing:** Rust has the text of every file. The webview only sends the choices, the description and the name, as one line each, without hidden characters. The files are written in the private folder, so they are there when the project appears in its final folder.
- **A file from the tool always stays.** If one is already there when DevLab writes, it's kept. This also counts names that differ only in upper and lower case, any `readme.*`, and `license.*`, `licence.*`, `copying.*` or `unlicense.*`. The message after creating the project says which files came from the tool.

**From the library,** the form offers a kit, a design system and a spec template, each of them optional. Items and kits that aren't valid aren't offered.

- **Together, they are one kit that is only in memory.** If the kit already has a file of an item, that file is only used once, at the kit's path. If two choices use the same path, or one needs a folder where the other has a file, the form says so, and the project can't be created. Problems within one kit are shown in the preview, as always.
- **Where items go:** to their own target if they have only one file and a target. Otherwise, design systems go to `docs/specs/design-system/` and spec templates to `docs/specs/`. Kits can also write settings files there (ADR-0010).
- **After the project was created and added to DevLab,** the preview of kits shows every file (SPEC-phase-3.md §6). Nothing is written before it's confirmed there. "Skip and open the project" leaves them all out. If the library can't be used any more, the page says that the project was created, and that nothing was added.
- **Tracking:** files from an item that isn't part of the kit have the item's id as their `kit` in `.devlab/kit.json`, such as `design-system/acme`. Only ids have a `/`, so they can't be taken for a kit. The AI Context tab doesn't call them kits.

## 6. Git, opening, and acceptance (M25)
**Afterwards** is the last part of the form. "Create a Git repository" is on at first. "Open it in …" is off at first, and only there if an editor was found. The confirmation says what happens. The steps always have this order: create the project, add it to DevLab, show the library's files, git, then the editor. So the first commit also has the files that were applied from the library.

**The repository** is created with `git_init`, which uses the same `git init` as a new library (ADR-0009): the branch is `main`, without templates, so there are no hooks.
- It needs no trust, because nothing in the project runs, changes or is staged. Only a folder in a scan root can become a repository. A scan root, or a folder that contains one, can't.
- **A folder that is in a repository never gets its own,** also if that one is above the scan root. Only a `.git` that is clearly missing doesn't count. If that's known before, or git wasn't found, the confirmation says so, and the step is left out.
- If it can't be created, the page says why, and can try again. The project stays.

**The first commit** is shown before anything is staged: every file, the message ("Initial commit" at first), the branch, and the author.
- **"Commit…" asks for trust in the usual native dialog** (ADR-0008). Without it, nothing is staged. If the folder is already trusted, for example because a repository was there before, DevLab doesn't ask again (ADR-0008 §4).
- Then it stages exactly the files that were shown, and checks them and the message for secrets, like in the library. A possible secret, or a file that can't be fully checked, needs a confirmation. "Cancel" commits nothing, and the files stay staged.
- Right before the commit, DevLab looks again. If another program staged a file that wasn't shown, nothing is committed. Another program can still change a file in between, like for every commit (ADR-0008).
- It isn't possible if git doesn't know a name and email, if there are too many files to show them all (more than 5,000), or if there is another repository in the project. "Check again" reads the files again. If a hook stops the commit, its output is shown.
- **"Open the project without a commit"** is always possible, except while it commits. The repository stays.

**The editor** is the default one, like for every project without its own. If it can't be started, DevLab says so, and the project stays.

## 7. Acceptance criteria
1. Every rule in §1 has tests that try to break it, on Windows and macOS.
2. Each template creates a project that DevLab detects with the right stack.
3. With every step, a new project takes one pass through the form, and no step needs a terminal.
4. Cancelling, a failed tool, a full disk and a missing network leave nothing half-finished in the chosen folder. DevLab says what happened.
5. The new screens are fully usable by keyboard, and axe finds no AA problems in either theme.
6. Lint, typecheck and all tests pass in CI on Windows and macOS. No test needs the network.

**Acceptance pass** (M25, 2026-12-01):

| # | How it was checked |
|---|---|
| 1 | Rust, unit and e2e tests for each rule in §1. CI runs them on Windows and macOS, except where a test is only for one system. The real Windows app was also tested in each milestone, with requests like those of a compromised webview (M22 to M25), a hostile `global.json` and `Directory.Build.props` (M22), and a native question that was cancelled (M23) |
| 2 | Real Windows app: all four .NET templates (M22). All 16 npm projects were created with DevLab's own code but without the native question (M23, and again in M24 with the basic files). In M23, the app then found all 16 in a scan, with the right stacks, and all of them could be built. For Tauri, only its web part was built |
| 3 | Real Windows app: one pass through the form for a .NET project with all basic files, a kit, a design system and a spec (M24), and with its repository (M25). Both need no terminal. The first commit needs a name and email in git, which DevLab doesn't set up |
| 4 | Cancelling: a real `dotnet` (M22) and a real npm download (M25). Failed tools: tests with test programs. Missing network: real npm with a proxy that refuses connections. It failed after 71 s, and its output said why (M25). **Full disk: not tested.** Rust tests cover a copy that fails partway, which is removed again. In the cancelled and offline tests, nothing was left in the chosen folder, and no process was left |
| 5 | e2e tests with the keyboard, such as Enter, focus and lists, but not for every step. axe (WCAG A and AA) on the new screens in both themes. It found no problems |
| 6 | CI passed on Windows and macOS before the PRs of M21 to M24 were merged. M25 was merged while its CI was still running. It then passed on both systems, for the PR and on `main`, and no browser test needed a retry. Locally, M25 never passed every check in one run. One Chromium test was fixed before the merge. A WebKit failure happened because a README that loads moved the panels below it (fixed in M26). Clicks that sometimes wait too long in WebKit, also in M24, are still unexplained |

Some checks still have to be done by hand:
- **Answer "Download and run" with yes,** for at least one npm template. The automated tests only cancel this question, so the download, the creation and adding the project to DevLab were never tested together in the real app.
- **Answer the question about trust with yes,** and make the first commit of a new project. Tests cover staging and committing, but the question was only cancelled.
- Open a new project in the editor. Tests only use mock data for this step, so that no editor opens on the computer that runs them.
- Create a project on a disk that gets full, and with antivirus software that blocks files.
- Use a company's registry or proxy that really works.
- Close the window while a project is created, and while the kit preview has merged text.
- Use every new screen only with the keyboard, and with a screen reader.
- Use everything on macOS. CI builds DevLab and runs the automated tests there, but nobody has used it. The tools weren't run on macOS.

## 8. Milestones
| M | Contents |
|---|---|
| M21 | This spec, the ADR, and finding tools, read-only |
| M22 | The form, running tools, and .NET projects (steps 1, 2 and the import in 6) |
| M23 | JavaScript, TypeScript and Tauri projects (step 2) |
| M24 | AI kit, design system, spec template and basic files (steps 3 and 4) |
| M25 | Git, opening the project, and the acceptance pass (steps 5 and 6, without GitHub) |
