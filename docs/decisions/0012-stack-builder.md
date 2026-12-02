# ADR-0012: Choosing a stack

- **Status:** Accepted
- **Date:** 2026-12-01

## Context
Phase 4 creates projects from ten templates. Some have a choice of CSS frameworks. Phase 5 adds many more choices, such as a backend, a database and code tools. This has three problems:

- **Combinations grow fast.** Five categories with four choices each have more than 1,000 combinations. Nobody can try them all, and a test that only reads the generated text can't show that they work.
- **Choices depend on each other.** A similar website, tried on 2026-12-01 with two stacks, suggested PostgreSQL in Docker with a driver for Neon, shadcn/ui without Tailwind, and HeroUI's React package for Svelte. Each choice was fine, but not together.
- **More code is downloaded and written.** [ADR-0011](0011-running-scaffolding-tools.md) only allows tools with a lockfile. A tool can also download something else itself, such as a template, which that lockfile doesn't cover.

## Decision
1. **Rust has the catalog:** the categories, the choices, their names and descriptions, and the rules between them. This is in `src-tauri/src/scaffold/`, the same exception as in ADR-0011 §1. TypeScript only knows ids and rules, not specific stacks.
2. **A project starts from a base:** one template, as in Phase 4. Add-ons change its result. The webview only sends the id of the base, the ids of the choices, and what it sends today (ADR-0011 §1).
3. **Every choice says what it works with.** A choice isn't available unless its rules allow it. There are two kinds of rules: what it **needs** (at least one choice from a list), and what it **can't be combined with**. Each rule has a reason that the user can read.
   - TypeScript uses the rules to show what is possible and why. It never adds, removes or changes a choice without saying so.
   - **Rust checks every request again** against the same rules, and refuses unknown ids, two choices in a category that allows one, and combinations that the rules don't allow.
4. **Only tested combinations are offered.** Rules alone don't show that a combination works. Rust has the list of tested sets for each base. A set that isn't on the list can't be created, even if no rule is against it.
   - **Tested means:** created with DevLab's own code, its dependencies installed with install scripts off, and built, or type-checked if it has no build. What can't be built that way, such as the Rust part of a Tauri project, is listed as a limit.
   - The sets of M27 were created before Phase 5. The npm ones were built in M23, and the .NET ones in M27, because they had only been created before.
   - If a package needs its install script to build, the add-on isn't offered until there is a safe and tested way.
   - Runtime behavior, such as using a real database, is only tested if the milestone says so.
   - **Known problems can have a note** (M30). Before, every set had to build. Now a set with a problem that the user can fix can also be offered, if:
     - DevLab can create it, and its packages can be installed,
     - its note says what happens and how to fix it, and exactly that fix was tried and works,
     - and it isn't against a safety rule, and doesn't break DevLab or existing projects.

     If DevLab can fix a problem safely, it does that instead of showing a note. Without a fix that works, the set is put on hold. Rust still only creates sets on its list. Notes can also say what is needed, such as the internet.
   - **Notes are shown before anything is created:** with the choices, in the preview and in the confirmation. Rust has their text. The ones in the confirmation come from Rust's plan, so they don't depend on what the page chooses to show.
5. **Add-ons don't run programs.** Rust has the text of every new file. Changes to files that a tool created are exact edits, which have to match exactly once (ADR-0011, M23). All of them are checked before the first one is written, together with the names of the new files (M29). If one doesn't match, or a new file's name is taken, nothing is created. A new file can be in a new folder, such as `src/lib/utils.ts` for shadcn/ui. Its path is a constant in Rust, with plain names only, and DevLab creates the missing folders (M31).
   - If the official tool has an option for the same thing, DevLab uses that instead of an add-on. For example, `create-next-app` sets up Biome, so no add-on has to replace ESLint.
   - An add-on never replaces a file from a tool or from another add-on. Two add-ons that change the same part of a file need their own test together.
   - Add-ons that need a command, such as a generator, aren't offered until an ADR allows that command.
6. **Nothing is downloaded outside a lockfile.** A tool that would download its own template isn't used that way. The template is a package in the lockfile, with its checksum, and DevLab gives the tool that local copy. If that isn't possible, the tool isn't offered. Expo's tool can't do this, so DevLab copies the template without it ([ADR-0013](0013-template-packages.md)).
7. **Secrets are never created, stored or asked for.** Add-ons can only write placeholders, such as in `.env.example`. A file with real values is never written. `.gitignore` has to cover `.env` before such an add-on is offered. Docker Compose files only publish ports on `127.0.0.1`. They have no default password.
8. **Versions:** tools and their templates are exact, in lockfiles. Add-ons write version ranges that were tested together, as the tools do. DevLab doesn't install them (ADR-0011 §5), so installing them later can bring newer versions. So "tested" is about the day of the test, and the app doesn't say that every later install works.
9. **Presets are only lists of ids.** They go through the same checks as any other choice. A preset that isn't valid any more is shown with the reason, and is never changed without saying so.

## Consequences
- **There are fewer choices than on similar websites,** but each combination was really created and built.
- Each new choice needs its rules, its tested sets, and tests of the result with every base it works with. Changing a tool's version means testing all of its sets again.
- Tests that create and build real projects need the network, so they aren't part of CI. The PR has to list what was tested and with which versions. CI checks the rules, the sets and the edits.
- The same rules are in Rust and TypeScript, and tests use the same examples for both.
- Our own design, names and texts are used. Code from similar projects is only used if its license allows it, and the PR names it.
