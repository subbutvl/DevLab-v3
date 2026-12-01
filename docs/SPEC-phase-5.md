# Phase 5 Spec — Stack builder

**Goal:** choose a project's stack visually, see what will be created, and only get combinations that work.

Covers Phase 5 in the [PRD](PRD.md). Read [ADR-0011](decisions/0011-running-scaffolding-tools.md) and [ADR-0012](decisions/0012-stack-builder.md) first. Creating, importing, the library, git and the editor work as in [Phase 4](SPEC-phase-4.md). Each section from §4 on is completed at the start of its milestone.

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
`src/core/stack/` has the rules. It's pure TypeScript without specific stacks, and gets the catalog as data. Until M27, nothing in the app uses it.

- **A catalog** has categories and choices. A category allows one choice or several, and can be required. A choice belongs to one category.
- **"Needs":** at least one choice from a list, for example one of several databases. A choice can have several of these rules, and all of them have to be met.
- **"Can't be combined":** works in both directions, even if only one of the choices has the rule.
- **Each choice is** chosen, available, or blocked with every reason. A chosen one can always be removed, even if others need it.
- **In a category with one choice,** choosing another one replaces it. Both are checked as they would be after that, so the old choice doesn't block the new one.
- **The whole selection** has a list of problems: unknown ids, ids that are there twice, too many choices in a category, required categories without a choice, and rules that aren't met. It can only be created if there are none.
- **If a change breaks another choice,** that choice stays and is shown as a problem with its reason. Nothing is removed or added for the user.
- **A catalog can be wrong,** so it's checked too: ids that are there twice, choices in unknown categories, rules about unknown choices, rules that can never be met because all choices that are needed are in conflict, and a choice that conflicts with itself.

The tested sets (ADR-0012 §4) and the check in Rust come with the catalog in M27. Both use the same examples in their tests.

## 3. Also in M26
- **The README is the last panel on a project's page.** Before, it moved Scripts and Dependencies down by 265 px when it had loaded, so a click at that moment missed them.
- The phases have new numbers: GitHub is Phase 6, health Phase 7, and extras Phase 8.

## 4. The new screen (M27)
Cards in categories, a summary of the choices that stays visible, presets, and a preview of the files and commands before anything is created. It replaces the template list, with all of today's templates and CSS frameworks. The catalog and the tested sets in Rust. No new stacks yet. Then a pause, so that the screen can be tried before more choices are added.

## 5. After M27
These are added one by one. The order is decided after M27, and each one gets its own milestone or more.

| Choices | What has to be solved first |
|---|---|
| Code tools and UI: ESLint, Prettier, Biome, Zod, shadcn/ui | Which tools each template already has. shadcn/ui normally uses its own command, which isn't allowed (ADR-0012 §5) |
| Backend and database: Hono, Express or Fastify; SQLite or PostgreSQL; Drizzle or Prisma; an optional Docker Compose file | How projects with a backend and a frontend are laid out, and packages that need install scripts or generated code |
| Better Auth, and more options for .NET | It needs a database, and a secret that DevLab never creates |
| **Mobile apps with Expo** | `create-expo` can download a template by itself. DevLab has to give it one from its lockfile, and test how the tool reads it. Building for iOS needs a Mac |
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
| M28+ | The choices in §5, one by one. The order is decided after M27 |
