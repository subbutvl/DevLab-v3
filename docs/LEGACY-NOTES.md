# Legacy Notes — what DevLab-V2 taught us

DevLab-V2 (`D:\OrganizedProjects\Projects\DevLab-V2`) was a working prototype: an Express 5 + TypeScript API with JSON-file storage, and a React 19 + Vite + shadcn frontend. It proved the idea and is still in daily use until v3 matches it. It is **not** being migrated; this file keeps what's worth knowing so the old code can retire.

## Keep: behavior that worked
- **Discover → review → import.** Scanning never adds projects silently; the user picks what to import. *(Kept: onboarding and the review dialog.)*
- **Stop descending at a project.** Once a folder is a project, don't treat its subfolders as separate projects. Avoids listing every package of a monorepo. *(Kept, now with `.git` as the strongest boundary and markers collected up to depth 2.)*
- **`frontend/` + `backend/` = one full-stack project.** *(Generalized: a project can have several stacks with their own folders.)*
- **Folders skipped while scanning:** `node_modules .git .svn .hg dist build out .next .nuxt .turbo .cache .vite .parcel-cache .yarn coverage .idea .vscode` plus all hidden folders. *(Kept, plus `bin obj target .vs`.)*
- **Framework detection order:** Electron > Next.js > Angular > Vue/Nuxt > React > Node.js. *(Kept; Svelte, SvelteKit and Nuxt now have their own labels.)*
- **README summary:**
  - Read the first 4 KB and skip front matter, headings, code fences, HTML comments, horizontal rules, image-only lines, reference links and HTML tags.
  - Take the first paragraph, strip inline markdown, and cut at a word boundary at about 200 characters with "…".
  - Use the package.json description if the README gives nothing.
  - *(Port as-is into `core/`; it's well tested in practice.)*
- **README detection:** case-insensitive match on `README.md`, keeping the file name's casing on write. Writes go to a temp file, then rename.
- **NEW badge:** marks only the most recent import batch in a workspace. *(Kept.)*
- **Missing flag:** a project whose folder is gone shows `MISSING` and is not removed automatically. *(Kept, plus "Locate…".)*
- **Per-action spinners:** each project's action shows its own loading state; results go to toasts. *(Kept.)*
- **UI look:** neutral shadcn palette, Geist, 11–13 px type, mono for names and paths, a dense table plus a detail view with README / package.json tabs. *(Formalized in DESIGN-SYSTEM.md.)*
- **Category guess** (Desktop / Mobile / Web App / Backend / CLI / Library from dependencies) and **tool tags** (typescript, tailwindcss, vite, vitest, jest, eslint, prettier, storybook). *(Optional; may come back as automatic tags.)*

## Keep: scaffold templates (input for Phase 4)
- JS: none, React, Vue, Svelte, Angular, each with CSS: none, Tailwind 4, Bootstrap 5.
- **Vite** (React/Vue/Svelte):
  - `npx --yes create-vite@latest . --template {react-ts|vue-ts|svelte-ts}`, then `npm install --legacy-peer-deps --no-audit`.
  - Tailwind: `npm i -D tailwindcss @tailwindcss/vite`; add the plugin to `vite.config.ts`; replace the main CSS file (`src/index.css` | `src/style.css` | `src/app.css`) with `@import "tailwindcss";`.
  - Bootstrap: `npm i bootstrap`; add `import 'bootstrap/dist/css/bootstrap.min.css'` at the top of the main file.
- **Angular:**
  - `npx --yes @angular/cli@latest new <name> --routing --style=css --skip-git --skip-install --defaults`, then install.
  - Tailwind: `tailwindcss @tailwindcss/postcss` + `postcss.config.js` + `@import "tailwindcss"` in `src/styles.css`.
- **Blank:** `npm init -y`. Afterwards, patch the package.json name (slugified) and description.
- Angular scaffolding can take minutes, so stream progress; don't block on a 5-minute timeout.
- Project names are rejected if they contain `< > : " / \ | ? *` or control characters; creation is refused if the folder already exists.

## Don't repeat: problems found in V2
| Problem | V3 answer |
|---|---|
| Open CORS + an API that opens or deletes **any** path | Rust allowlist, containment checks, no HTTP server (ADR-0007) |
| `rm -rf` of `node_modules` with no confirmation | Trash only, plus a confirmation |
| Status from the **folder's** modified date (only changes when top-level entries change), so it was often wrong | Last git commit date, or newest file time (ARCHITECTURE → Activity) |
| One `package.json` = one framework; .NET and Tauri invisible; Svelte shown as Node.js | Stack providers, several stacks per project |
| Six hardcoded workspaces | Custom workspaces |
| Hardcoded base path for new projects | Chosen from the configured roots |
| Favorite, sizes, "archived" and "Playground" defined but never set | Ship fields only when something actually sets them |
| Placeholder buttons (top-bar search, refresh, help) and static pagination | Don't ship placeholders; hide or disable with a "coming in phase N" tooltip |
| 256 KB request-body limit silently lower than the 1 MiB README limit | One limit per operation, enforced in one place (Rust) |
| Theme forced to dark and not saved; `next-themes` installed but unused | Follow the system theme by default; save the user's choice |
| Data folder relative to the working directory (`process.cwd()/data`) | OS app data folder |
| No tests | Fixtures and unit tests from M1; CI on Windows and macOS |
| Boilerplate READMEs | Real README and docs from day one |
| macOS terminal command built by string concatenation (quote escaping only) | Argument arrays only, no shell interpolation |
