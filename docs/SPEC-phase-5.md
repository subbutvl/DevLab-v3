# Phase 5 Spec — Stack builder

**Goal:** choose a project's stack visually, see what will be created, and only get combinations that work.

Covers Phase 5 in the [PRD](PRD.md). Read [ADR-0011](decisions/0011-running-scaffolding-tools.md), [ADR-0012](decisions/0012-stack-builder.md) and [ADR-0013](decisions/0013-template-packages.md) first. Creating, importing, the library, git and the editor work as in [Phase 4](SPEC-phase-4.md). Each section from §4 on is completed at the start of its milestone.

## Out of scope for Phase 5
GitHub (Phase 6). Installing dependencies, and running, building or deploying the new project. Accounts, secret keys, payments and hosted services, except Clerk with placeholders for its keys (§5.7). Cloudflare Workers and Convex. The user's own templates or commands, and sharing stacks online.

---

## 1. Safety rules
These apply to every milestone, with those of Phase 4. Each one needs tests that try to break it.

1. **The webview can't create a combination that isn't offered** (ADR-0012 §1 to §4). Rust checks every id, category, rule and tested set again.
2. **Add-ons don't run programs** and never replace a file (ADR-0012 §5).
3. **Nothing is downloaded outside a lockfile,** also not by a tool (ADR-0012 §6).
4. **No secrets** are created, stored or asked for (ADR-0012 §7).
5. **Nothing changes silently.** If a choice isn't possible any more, DevLab says why, and the user decides.

## 2. Which choices work together (M26)
`src/core/stack/` has the rules. It's pure TypeScript without specific stacks, and gets the catalog as data. The new screen (M27) uses it.

- **A catalog** has categories and choices. A category allows one choice or several, and can be required. A choice belongs to one category.
- **"Needs":** at least one choice from a list, for example one of several databases. A choice can have several of these rules, and all of them have to be met.
- **"Can't be combined":** works in both directions, even if only one of the choices has the rule.
- **Each choice is** chosen, available, or blocked with every reason. A chosen one can always be removed, even if others need it.
- **In a category with one choice,** choosing another one replaces it. Both are checked as they would be after that, so the old choice doesn't block the new one.
- **The whole selection** has a list of problems: unknown ids, ids that are there twice, too many choices in a category, required categories without a choice, and rules that aren't met. It can only be created if there are none.
- **If a change breaks another choice,** that choice stays and is shown as a problem with its reason. Nothing is removed or added for the user.
- **A catalog can be wrong,** so it's checked too: ids that are there twice, choices in unknown categories, rules about unknown choices, rules that can never be met because all choices that are needed are in conflict, and a choice that conflicts with itself.

Rust checks a selection with the same rules, and then against the tested sets (§4). Its tests use the same example as those in TypeScript.

## 3. Also in M26
- **The README is the last panel on a project's page.** Before, it moved Scripts and Dependencies down by 265 px when it had loaded, so a click at that moment missed them.
- The phases have new numbers: GitHub is Phase 6, health Phase 7, and extras Phase 8.

## 4. The new screen (M27)
It replaces the template list and the list of CSS frameworks. Everything else from Phase 4 works as before: basic files, the library, git and the editor. There are no new stacks yet. After M27 there is a pause, so that the screen can be tried before more choices are added.

**The catalog** is in `src-tauri/src/scaffold/catalog.rs`, and the webview gets it with `scaffold_catalog`:

| Category | Choices |
|---|---|
| Project (one) | Web: React, Vue, Svelte, Angular and Next.js. Desktop: Tauri with React. .NET: Web API, Blazor, console app and class library |
| CSS framework (optional, one at most) | Tailwind CSS and Bootstrap. Both need one of the web projects |

- **20 tested sets:** the five web projects with no CSS framework, Tailwind CSS or Bootstrap, and the other five projects. "No CSS framework" isn't a choice any more: it's what you get without one. The rules allow exactly these sets, and a Rust test checks that.
  - All of them were created with DevLab's own code. The npm sets were built in M23 (for Tauri, only its web part), and the .NET sets in M27 with SDK 11.0.100.
- **Presets:** web app (React and Tailwind CSS), website (Next.js and Tailwind CSS), desktop app (Tauri), and API with .NET. A preset replaces the choices. One that isn't valid can't be used, and says why.

**The screen** has two columns that scroll on their own, so the window doesn't:
- **On the left** are "Choose" and "Preview". "Choose" has the presets, the cards, and then the basic files, the library and "Afterwards". Nothing is chosen at first.
- **On the right,** the name, the choices with their problems, and the location stay visible. "Continue…" is always at the bottom. It's dimmed if the project can't be created yet.
- **A blocked card** shows every reason. It can have the focus, so that a screen reader can read them, but it can't be chosen. A choice that doesn't work any more stays, with its reason in the summary, and can be removed there. If only the tested sets are against a combination, the summary says that it wasn't tested.

**The preview** comes with the catalog, so nothing runs or is created to show it:
- **Commands** are in short: without paths, and with the exact version of npm tools and all options of the tool. A name that isn't valid is shown as `my-app`. The confirmation still shows exactly what runs.
- **Files** are a tree of every file, and show what DevLab adds or changes. The lists for npm tools come from projects that were really created. The ignored test `creates_every_npm_project` compares them again. The files of .NET projects depend on the installed SDK, so only the ones that DevLab adds are listed. Files from the library and git aren't part of it.

**In Rust,** `catalog::resolve` checks every request from the webview: unknown ids, ids that are there twice, the categories, the rules, and then the tested sets. `scaffold_plan` and `scaffold_create` only take ids (`choices`) instead of a template and a style. `scaffold_templates` is gone.

**The same projects as before:** all 20 sets were created with the code before and after M27, and every file is the same. For each set, a Rust test also compares the tool's options, DevLab's edits and the basic files.

## 5. After M27

### 5.1 Expo (M28)
Two new projects in the group "Mobile", and the preset "Mobile app" (Expo):

| Choice | What it is |
|---|---|
| Expo | `expo-template-default` 58.0.36: Android, iOS and the web, with sample screens and Expo Router. DevLab can add an `.editorconfig` |
| Expo (blank) | `expo-template-blank-typescript` 58.0.36: an empty app for Android and iOS. DevLab can add a README and an `.editorconfig` |

- **Both are tested sets on their own,** so there are 22. They can't be combined with a CSS framework. The other 20 sets create the same files as before.
- **No tool runs** (ADR-0013). npm downloads the template, with the same question as for tools, but for a template. DevLab checks that nothing else was installed, copies the files, and changes `app.json` and `package.json`. A tested set has `copies`, the package and its version, and a download has `runs`. The preview, the confirmation and the native question use them to say what happens.
- **Node.js** 22.13, 24.3, 26.0 or later versions of these are needed, or any newer major version, as for Expo and React Native. The check is before the download.
- **Names** of packages that the project uses, such as `expo`, are refused after "Continue…", with the reason.
- **Projects with `expo` as a dependency** are shown as "Expo", with its icon, also if DevLab didn't create them. Before, they were "React".
- **Limits:** the default template doesn't pass its type check, because of a mistake in Expo's own code, and before Expo creates `expo-env.d.ts`. Its Android, iOS and web bundles work, but no app was built or started. Only npm 11.19 on Windows was tested.

### 5.2 Code tools (M29)
A new category, "Code tools". It's optional, and several can be chosen. They're the first add-ons (ADR-0012 §5), in `scaffold/code_tools.rs`, and only for web projects. What each one works with depends on what the templates already have:

| Choice | Projects | Why not the other web projects |
|---|---|---|
| ESLint | Vue, Svelte and Angular | Next.js already has it. React has Oxlint. It also has TypeScript 7.0, and `typescript-eslint` 8.74 needs a version below 6.1 |
| Prettier | React, Vue, Svelte and Next.js | Angular already has it |
| Biome | Next.js, instead of ESLint. Not with Prettier | React already has Oxlint, and Angular has Prettier. For Vue and Svelte, see below |
| Zod | All five | |

- **97 sets:** each web project with each CSS choice (none, Tailwind CSS or Bootstrap), and every mix of code tools that it can have. That's 4 mixes for React and Angular, 8 for Vue and Svelte, and 6 for Next.js. The other seven are as before. A set with an npm tool is only on the list if `project-files.json` has its files. So a rule alone can't offer something new.
- **New files:** `eslint.config.js` (Angular: `eslint.config.mjs`), or `.prettierrc` and `.prettierignore`. They never replace a file. If one is already there, nothing is written. The preview shows them as added, and the confirmation lists them. A tested set has `adds`, and a plan has `creates`.
- **`package.json`** gets the packages, and the scripts `lint` (ESLint) and `format` (Prettier). Zod only adds a package. Each edit puts text before a line that all the others keep, so every mix works. A Rust test tries each mix on the parts of `package.json` that the edits use.
- **Biome is set up by `create-next-app`** (`--biome` instead of `--eslint`), which also chooses its exact version. On Windows, the tool ends `package.json` with a Windows line end, and Biome reports that as an error in the new project. So DevLab makes an edit that keeps the text, but changes the line ends. It also makes sure that the tool set up Biome. If not, the project isn't created.
- **Nothing is installed,** as for all projects. The project's first `npm install` gets the packages.
- **Prettier's settings** match the style of each template's code. New projects aren't formatted. `npm run format` does that.
- **Biome isn't offered for Vue and Svelte.** Biome 2.6.9 was tried on new projects. By default, it only checks the scripts in their files. So it said that code used only in a template is unused, with fixes that could remove it. With its experimental support for the whole file, a new project didn't pass its check, because of the template's links. These rules weren't turned off to hide that.
- **Versions are ranges,** except for Biome's. They're the ones that were tested together, but a later install can bring newer versions (ADR-0012 §8). The ESLint 9 that Next.js comes with is out of support. DevLab doesn't change that.
- **What was tested (2026-12-01 and 2026-12-02, Windows, Node.js 26.7.0, npm 11.19):** all 97 sets were created with DevLab's own code, and each one with an npm tool has exactly the files on its list. The 22 sets from M28 create the same files as before. For each of the 75 new sets, the packages were installed with install scripts off, and the project was built as it was created. Then its `lint` and `format` scripts ran if it has them, Prettier's result was checked, `lint` ran again after formatting, and a small script used Zod. In the end, all 357 steps passed.
  - **The first run had three failures:** for two sets with Biome, `npm run lint` failed because of the line ends. After that was fixed, all sets were created again. Only `package.json` in these two was different, and both passed. One build couldn't reach Google Fonts, and passed when it was built again.
- **Limits:** new Next.js projects need the internet to build, because the template uses fonts from Google. That isn't new. No project was started in a browser. The code tools were only tested with the code of the templates.

### 5.3 Notes, "No …" cards and package managers (M30)
**Notes** (ADR-0012 §4) are in Rust, in `scaffold/notes.rs`. A note belongs to a list of choices, and is shown if all of them are chosen. It has a title, what happens, and how to fix it if it can be fixed. The page shows them below "Your choices" and in the preview. The confirmation shows the ones from Rust's plan. A Rust test checks that each one belongs to at least one tested set.

| Choice | Note |
|---|---|
| Expo | The type check finds three errors in the template. The note has the fix: create `expo-env.d.ts`, and make a small change to a type. Exactly these steps were tried on a new copy, where the type check passed and the web bundle was built |
| Next.js | Building needs the internet, because the template uses fonts from Google |
| Yarn | Only Yarn 1.22 was tested |

**"No …" cards:** a category can have one for choosing nothing: "No CSS framework", "No code tools", and "npm" as the default package manager. It isn't a choice with an id. It's pressed if nothing else in its category is chosen, and clicking it removes those choices. Rust gets the same request as before. A category without other choices isn't shown at all, such as API, database, ORM and payments for now.

**Package managers:** pnpm and Yarn, for React, Next.js, Tauri and Expo. All other npm projects use npm for now. DevLab still uses npm for its own downloads, and never starts pnpm or Yarn.
- **An edit adds `packageManager`** to `package.json` with the exact version that was tested (pnpm 11.25.0 or Yarn 1.22.22). What happens if another version is installed wasn't tested.
- `create-next-app --use-pnpm` isn't used, because it starts pnpm to find its version. DevLab makes the edit for all projects.
- **Tauri** runs two commands from `tauri.conf.json`, which would still use npm, so DevLab changes them. In Expo's README, it changes the commands that use npm.
- **pnpm 11 stops an install if it blocked an install script.** None of the packages in the seven projects of the first trial has one. A planted package was found by the same check.
- **Prettier would format `pnpm-lock.yaml`,** but not `yarn.lock`. So pnpm projects with Prettier get their own `.prettierignore`.
- **DevLab shows the package manager of a new project** from `packageManager`, because there's no lockfile yet. A lockfile still comes first.
- **Tested with 163 sets,** 66 of them new: React and Next.js with every style and all their code tools, Tauri, and both Expo templates, each with pnpm and Yarn. All were created again with DevLab's code. The 97 older ones were exactly the same as in M29, with 2126 files.
  - **Every new project:** its packages were installed without install scripts. Then it was built: the web part for Tauri, the Android and iOS bundles for Expo, and also the web bundle for the default Expo template. Lint, formatting and Zod were checked if the project has them, except `expo lint`, which would first install ESLint. Nothing after the install changed the lockfile, not even formatting. No package in the pnpm projects has an install script.
  - **The first run had three failures:** three Next.js projects couldn't connect to Google Fonts during the build. There were short network problems during that run, but not at exactly the same times. Their first results were kept, and each one passed when it was installed and built again. The other 63 passed the first time. No other install was repeated.
- **Limits:** only these two versions were tested, and only on Windows. No app was started, Tauri's own build wasn't run, and not every command in the READMEs was run.

### 5.4 UI libraries (M31)
A new category, "UI library", with a "No UI library" card. Only one can be chosen. They're add-ons in `scaffold/ui_libraries.rs`, and for now only for React (Vite). Next.js and Tauri with React come later, after their own trials. Material UI is only here, and not also under "CSS framework", so it can't be chosen twice.

| Choice | Needs | What DevLab adds |
|---|---|---|
| Material UI 9.6 | No CSS framework | `@mui/material` and Emotion. In `main.tsx`, a `ThemeProvider` around the app, with a theme that has CSS variables and both color schemes |
| Chakra UI 3.38 | No CSS framework | `@chakra-ui/react` and Emotion. A `ChakraProvider` with a system whose `light` and `dark` conditions are the system's color scheme |
| Mantine 9.8 | No CSS framework | `@mantine/core` and `@mantine/hooks`. Its CSS before the template's, and a `MantineProvider` with `defaultColorScheme="auto"` |
| shadcn/ui | Tailwind CSS | What its manual installation says, for the `base-nova` style (below) |

- **Each one follows the system's light or dark mode,** like the template. With their defaults, the trial apps were hard to read in dark mode: the contrast of a label or heading was as low as 1.1. Without CSS variables, Material UI first showed light colors and then changed to dark ones.
- **Why the CSS framework is fixed:** shadcn/ui is made with Tailwind CSS. The others bring their own styles, so they're not combined with Tailwind CSS or Bootstrap. A blocked choice says why. Chakra UI keeps its own CSS reset, because without it, its fields look different.
- **shadcn/ui without its tool.** DevLab doesn't run `shadcn init`, but makes the same changes as the manual installation (https://ui.shadcn.com/docs/installation/manual):
  - The packages `shadcn`, `class-variance-authority`, `cn`, `lucide-react` and `tw-animate-css`, and `@base-ui/react` for the `base-nova` style. `cn` is shadcn's own small package, from the same publisher, and its components import `cn` from it.
  - The `@` alias in both `tsconfig` files and in `vite.config.ts`. The guide also sets `baseUrl`, but TypeScript 7, which the React template has, doesn't accept it any more, and the build fails. So only `paths` is set.
  - shadcn's CSS at the start of `src/index.css`, with dark mode from the system's setting instead of a `.dark` class.
  - The template's `--accent` is renamed to `--template-accent` in `index.css` and `App.css`. shadcn/ui has a variable with the same name, and would otherwise get the template's purple. Both have a `--border`, which stays: both are a light gray.
  - New files: `components.json` and `src/lib/utils.ts`. New files can now be in new folders (ADR-0012 §5). No components are added: `npx shadcn add button` adds them.
  - **Found in the test:** `shadcn add` doesn't install `@base-ui/react`, and without it, its components don't build. `shadcn init` would have added it, so DevLab does.
- **Edits:** after the CSS framework's, and before the code tools'. The packages are added in alphabetical order. Prettier, Zod, pnpm and Yarn work with all four, as for React without a library.
- **What was tested (2026-12-02, Windows, Node.js 26.7.0, npm 11.19, pnpm 11.25.0, Yarn 1.22.22):** 48 new sets, each library with every mix of Prettier and Zod, and with npm, pnpm and Yarn. All 211 sets were created again with DevLab's code, and each one with an npm tool has exactly the files on its list. The 159 older npm projects are exactly the same as in M30, with 3463 files.
  - **Every new project:** its packages were installed without install scripts. None has one. Then it was built as created, `lint` ran, `format` ran if it has Prettier, then Prettier's check and `lint` again, and a small script used Zod if it has it. The lockfile didn't change after the install. The files that DevLab writes already have Prettier's style, except the double quotes in the `@import` lines of `index.css`, as with Tailwind CSS before.
  - **In a browser:** each built project was opened in Chromium in light and dark mode, without the internet. There were no errors, the library's own colors followed the system, and the counter worked. The template's text has at least AA contrast, or is as before where the template itself is below that (its counter, 4.4 in light mode). Mantine's dark background is a lighter gray than the template's, so the contrast there is lower than without it (heading 14.1 instead of 16.2, counter 5.9 instead of 6.8).
  - **shadcn's own next step:** in copies with npm, pnpm and Yarn, `shadcn add button input` ran with install scripts off. Then each project built, and `lint` passed. Before Base UI was added, this build failed.
- **Limits:** only React. No app was started from `npm run dev`. Oxlint warns about shadcn's own `button.tsx` after `shadcn add button` (`only-export-components`), which is shadcn's code. Versions are ranges, so a later install can bring newer ones (ADR-0012 §8).

### 5.5 Desktop and mobile (M32)
Two new templates, and add-ons for Tauri and Expo.

| Choice | What creates it | Add-ons | Package managers |
|---|---|---|---|
| Electron with React (new, "Desktop") | electron-vite's starter `@quick-start/create-electron` 1.0.31, template `react-ts` | None: it already has ESLint and Prettier | npm only |
| .NET MAUI app (new, ".NET") | `dotnet new maui` | None | - |
| Tauri with React | as before | Prettier and Zod, and Material UI, Chakra UI or Mantine | npm, pnpm, Yarn |
| Expo and Expo (blank) | as before | Prettier and Zod | npm, pnpm, Yarn |

- **Electron: why not Electron Forge.** Its `create-electron-app` is Electron's official tool, but it always installs the packages, with their install scripts, and asks npm for its version. It has no option to skip that, so DevLab can't run it (ADR-0011). electron-vite's starter only copies files: its code was read before it was used. With `--skip` it asks nothing, and the project's name is always a valid package name, so it doesn't ask for one either. It has 8 packages, all with checksums, and none has an install script. Names of its own packages, such as `electron` or `vite`, are refused, because npm can't install a package with the project's name.
- **Electron needs install scripts.** The template's `postinstall` downloads Electron itself (`install-electron`), and `electron-winstaller`, which electron-builder uses, has one that picks its copy of 7-Zip (the script was read: it only copies two files in its own folder). DevLab never runs them. They run when the user runs `npm install`. pnpm 11 stops an install that has them, so Electron only offers npm for now. A note says this before the project is created.
- **MAUI** needs the .NET MAUI workload: without it, `dotnet new` doesn't know the template. A note says this. Installing the workload wasn't tried, because it changes the computer, and it was already there. Its template has its own `.gitignore`, so DevLab only offers a README, an `.editorconfig` and a license.
- **Tauri's Prettier** uses Prettier's own style, which its code already has, except that `create-tauri-app` ends its lines with `\r\n` on Windows. `npm run format` changes them to `\n`. Its `.prettierignore` also leaves out `src-tauri/target` and `src-tauri/gen`: Prettier only reads the `.gitignore` at the top. With pnpm, that file has the same lines, with pnpm's lockfile.
- **Expo's Prettier:** single quotes, 100 characters per line and `bracketSameLine`. Only 3 of Expo's own files differ from that, and none of the blank template's. Its native folders are in its `.gitignore`, which Prettier reads.
- **Zod** goes after the last package in `dependencies`, which works for all three, also with Tauri's line ends.
- **UI libraries for Tauri:** the same providers and settings as for React (§5.4), in Tauri's style with double quotes and semicolons. Tauri has no choice of CSS framework, so shadcn/ui isn't offered, and its card says why.
- **What was tested (2026-12-02, Windows):** 64 new npm sets: Electron, Tauri with 45 mixes of UI library, code tools and package manager, and Expo with 18. All 276 sets were created with DevLab's code, and each npm one has exactly the files on its list. The 207 older npm projects are exactly the same as after M31.
  - **Each new project** was installed with install scripts off, then built: the web part for Tauri, the Android and iOS bundles for Expo, and also the web bundle for the default template. Lint, formatting, Prettier's check and Zod were checked where the project has them, and the lockfile didn't change. 395 steps passed. The only failed step was the check for install scripts in the Electron project (`electron-winstaller`, above).
  - **Electron started:** in a copy, Electron's own install step downloaded Electron 44.12.0, and the built app was started once. Its window showed the template's page, without errors.
  - **MAUI** was built for Windows and Android, with 0 warnings and 0 errors. Its first restore downloads the packs for every platform it supports, which took a long time on this computer's connection.
  - **Tauri with a UI library** in Chromium, in both themes: no errors, the library's colors follow the system, at least AA contrast. With Mantine, the dark page has two grays: Mantine's body and the template's background.
- **Limits:** the Tauri apps themselves weren't built, only their web part. The Expo apps weren't started on a phone. MAUI wasn't built for iOS or macOS (that needs a Mac), and no MAUI app was started.

### 5.6 Presets (M33)
The user asked on 2026-12-02 for "some presets", and that they "can save their own presets (Stack)".

- **Four more presets from Rust,** for the newer choices: React with shadcn/ui (with Tailwind CSS and Prettier), React with Material UI, Electron app, and App with .NET MAUI. The five older ones keep their ids. A Rust test creates a plan for each one, and checks that ids and labels are unique.
- **The user's own presets** are in DevLab's SQLite database, in the new table `stack_presets` (migration 5): an id, a name, the ids of the choices, and when it was saved. Nothing else, such as the project's name, folder or basic files, is part of it. Rust never sees them. A preset only puts its choices on the page, and Rust checks them again before anything is created.
- **Saving:** "Save as preset…" is below "Your choices". It can only be used when the choices are a tested set. A dialog shows the choices and asks for a name: 1 to 60 characters, and unique without regard to case, also for letters such as Ä (SQLite's `NOCASE` only folds ASCII, so DevLab compares them itself). Only ids like the catalog's are stored, each once, at most 20.
- **Choosing:** they're under "Start with a preset", in a group "Your presets", by name. If they can't be loaded, an error with "Retry" says so, instead of an empty list. Like DevLab's own presets, one replaces the choices, and is pressed while exactly its choices are chosen.
- **When the catalog changes:** a new version of DevLab can remove a choice or a tested set. A saved preset then stays, can't be chosen, and says why, for example "DevLab doesn't know …" or "This combination isn't tested any more". A damaged row has no choices, and says what is missing. Both can still be deleted. DevLab's own presets are checked the same way.
- **Deleting** asks first, and says that only the preset is deleted: projects created with it and the current choices don't change. "Reset all data" also deletes them, and its confirmation says so. Its test now puts a row in every table, so a table that the reset leaves out is found. Before, it passed without this table.
- **Renaming** isn't offered: a preset can be saved again with another name, and the old one deleted.

### 5.7 Later
On 2026-12-02, during M32, the user wrote that M33, M34 and M35 wait until later, and that only presets come next: more presets, and the user's own presets. So **M33 is presets.** All the other choices in this section are later, not dropped.

The user sent this list on 2026-12-02, "along with your recommendations". React, desktop and mobile projects are tested with the most combinations, because the user creates them most. Each milestone can be split. What doesn't work is put on hold here, with its reason.

| M | Choices |
|---|---|
| M31 | Done: UI libraries for React (§5.4). More libraries, and Next.js and Tauri, can come later |
| M32 | Done: desktop and mobile (§5.5) |
| Later | TanStack Start, full-stack Next.js, Astro and full-stack Astro |
| Later | PWA, AI SDK, dotenv and Clerk. Only placeholders for keys (ADR-0012 §7) |
| Later | Express with Node.js, and "No web front end" |

- **On hold:** Flutter (the user wants it later, and it isn't installed on the development computer), and payments. The categories "Design system" and "AI tools" wait for the user's list.
- **Only "No …" on the list, so not shown yet:** API, database, ORM, database setup and payments.

After that, the other recommendations come one by one, if they're safe:

| Choices | What has to be solved first |
|---|---|
| Backend and database: Hono, Express or Fastify; SQLite or PostgreSQL; Drizzle or Prisma; an optional Docker Compose file | How projects with a backend and a frontend are laid out, and packages that need install scripts or generated code |
| Better Auth, and more options for .NET | It needs a database, and a secret that DevLab never creates |
| The user's own presets | Done in M33 (§5.6) |

## 6. Acceptance criteria
1. Every rule in §1 has tests that try to break it, on Windows and macOS.
2. Every combination that can be chosen is on the list of tested sets, and no other one can be created, also not with a request that skips the page.
3. Each blocked choice says why. No choice is added or removed without the user.
4. All templates of Phase 4 can still be created, with the same result.
5. The new screens are fully usable by keyboard, and axe finds no AA problems in either theme. They work in a 960×600 window, and the window itself doesn't scroll.
6. Lint, typecheck and all tests pass in CI on Windows and macOS, and locally before each PR. No test in CI needs the network.

## 7. Milestones
| M | Contents |
|---|---|
| M26 | This spec, ADR-0012, and the rules for which choices work together. The README panel |
| M27 | The new screen with today's templates, the catalog, and the check in Rust. Then a pause |
| M28 | Expo with two templates, ADR-0013, and recognizing Expo projects |
| M29 | Code tools: ESLint, Prettier, Biome and Zod |
| M30 | Notes for known problems, "No …" cards, and pnpm and Yarn |
| M31 | UI libraries for React (§5.4) |
| M32 | Desktop and mobile (§5.5) |
| M33 | More presets, and the user's own presets (§5.6) |
| Later | The other choices in §5.7 |
