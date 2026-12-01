# Phase 5 Spec — Stack builder

**Goal:** choose a project's stack visually, see what will be created, and only get combinations that work.

Covers Phase 5 in the [PRD](PRD.md). Read [ADR-0011](decisions/0011-running-scaffolding-tools.md), [ADR-0012](decisions/0012-stack-builder.md) and [ADR-0013](decisions/0013-template-packages.md) first. Creating, importing, the library, git and the editor work as in [Phase 4](SPEC-phase-4.md). Each section from §4 on is completed at the start of its milestone.

## Out of scope for Phase 5
GitHub (Phase 6). Installing dependencies, and running, building or deploying the new project. Accounts, secret keys, payments and hosted services. Cloudflare Workers and Convex. The user's own templates or commands, and sharing stacks online.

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

### 5.3 Later
These are added one by one. The order is decided together with the user, and each one gets its own milestone or more.

| Choices | What has to be solved first |
|---|---|
| UI: shadcn/ui | It normally uses its own command, which isn't allowed (ADR-0012 §5) |
| Backend and database: Hono, Express or Fastify; SQLite or PostgreSQL; Drizzle or Prisma; an optional Docker Compose file | How projects with a backend and a frontend are laid out, and packages that need install scripts or generated code |
| Better Auth, and more options for .NET | It needs a database, and a secret that DevLab never creates |
| The user's own presets | Where they are stored, and what happens when a choice changes |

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
| M30+ | The choices in §5.3, one by one |
