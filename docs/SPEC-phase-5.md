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

### 5.2 Later
These are added one by one. The order is decided together with the user, and each one gets its own milestone or more.

| Choices | What has to be solved first |
|---|---|
| Code tools and UI: ESLint, Prettier, Biome, Zod, shadcn/ui | Which tools each template already has. shadcn/ui normally uses its own command, which isn't allowed (ADR-0012 §5) |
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
| M29+ | The choices in §5.2, one by one |
