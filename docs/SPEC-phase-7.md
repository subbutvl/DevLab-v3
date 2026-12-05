# Phase 7 Spec — Health and triage

**Goal:** see which projects take space, which ones are at risk or dormant, and clean up or archive them safely. Check dependencies and record builds, only when the user asks.

Covers Phase 7 in the [PRD](PRD.md). Read [ADR-0007](decisions/0007-security-model.md), [ADR-0014](decisions/0014-registry-checks.md), [ADR-0015](decisions/0015-running-project-commands.md) and [ADR-0016](decisions/0016-archiving-projects.md) first. Phase 6 (GitHub) is on hold since 2026-12-02, so nothing here needs a sign-in. Each section from §4 on is completed at the start of its milestone.

## Out of scope for Phase 7
GitHub (Phase 6). Installing, updating or removing packages. Fixing vulnerabilities. Running a project's other scripts, such as `dev` or `start` (Phase 8, script runner). Anything automatic: every check that uses the network, every command that runs a project's code, and every cleanup or archive starts with a click.

---

## 1. Safety rules
These apply to every milestone, with those of the earlier phases. Each one needs tests that try to break it.

1. **Only allowed folders.** Every path that Rust measures, moves or trashes is canonicalized and checked against the allowlist (ADR-0007). A build folder is also checked to be inside its project.
2. **Links are never followed.** Measuring and cleaning up don't go through symbolic links or junctions, so they can't reach outside a project. A link itself is counted as a small file, and trashing a folder never trashes what a link points to.
3. **Nothing is deleted permanently.** Cleanup moves folders to the OS trash. Archiving moves or zips a project, and only removes the original after the copy was checked.
4. **Every destructive action has a preview and a confirmation** that lists what changes and how much space it frees. Nothing happens in the background.
5. **The network only after a question** (ADR-0014). A dependency check names the registry, and runs only when the user confirms. DevLab never sends anything else.
6. **A project's code only runs on click, in a trusted project** (ADR-0015): only its stack's known build or test command, with arguments as an array, a timeout and a Stop button.

## 2. What is already there
- The scanner finds each project's build folders (`artifacts`), such as `node_modules`, `dist`, `bin` and `obj`, from the stack providers.
- The activity status: Active, Recent, Dormant and Stale, from the last commit or file change ([Phase 2](SPEC-phase-2.md)).
- The git summary: uncommitted changes, commits that aren't pushed, and whether there's a remote.
- Trusting a repository, for git hooks ([Phase 4](SPEC-phase-4.md)).

## 3. Milestones
| M | Contents |
|---|---|
| M34 | This spec, ADR-0014 and ADR-0015. Measuring the disk size of projects and their build folders, and the new Health page (§4) |
| M35 | Cleaning up build folders: filters, a preview, and moving them to the trash |
| M36 | Health page fixes from use: search, filters and sorting, opening a project or a folder, keeping the scroll position, and projects with many build folders (§6) |
| M37 | Health buckets and score: Active, Dormant, Abandoned but safe to archive, and At risk (§7) |
| M38 | Archiving: mark as archived, move to an archive folder, or zip and move (§8) |
| M39 | Dependency health: end-of-life runtimes, and outdated and vulnerable packages, only on click (ADR-0014) (§9) |
| M40 | Build and test records, only on click in trusted projects (ADR-0015) (§10) |
| Last | Final Phase 7 check (§13) |
| M41 | Added after Phase 7, from use: a Health tab on each project's page, explanations of "at risk" and the score, and icons for every stack builder choice (§11) |

## 4. Disk sizes (M34)
- **A new page, "Health",** in the sidebar after Library. In M34 it has one view, "Disk": every project with its size and the size of its build folders, the largest first, and above it the total that build folders take.
- **Measuring starts with a click,** for all projects or one, and can be cancelled. Rust walks each project's folder on a background thread and reports progress (`health://progress`). Sizes are file sizes in bytes, not the space that the disk allocates. A folder that can't be read is skipped and counted, so the result says it's incomplete.
- **Rust gets only project paths** and the relative paths of their build folders. Each one is checked (§1.1). A build folder that isn't inside its project, or isn't a folder, is refused.
- **Links aren't followed** (§1.2). A project's walk stops after 2,000,000 entries and says so, and the other projects are still measured.
- **Results are stored** in SQLite (`project_sizes`), with when they were measured, so the page opens without measuring again. "Reset all data" deletes them. A size older than a project's last scan or activity is shown as old.
- **The table** has the project, its size, its build folders together (each one on hover), when it was measured, and "Old" or "Incomplete" with the reason. Each row can be measured alone. While measuring, the header says which project of how many, and Cancel stops it. A project that was only partly measured when it was cancelled isn't stored. Projects that couldn't be measured are listed with the reason, and the others are still measured.
- **The sizes are deleted with their project,** and with its scan root when its projects are removed.
- **Nothing is changed or deleted in M34.**

## 5. Cleaning up build folders (M35)
- **The Health page gets a second view, "Cleanup",** next to "Disk". It lists the build folders of measured projects, with their project, size and activity status, the largest first.
- **Filters:** the activity status (Dormant and Stale are on at first; a project whose activity isn't known yet counts as Stale only when that one is on), the build folder's name (all names the scanner found, all on at first), and a minimum size (any, 10 MB, 100 MB or 1 GB). Missing projects and empty or gone folders aren't listed. Projects that match but have no size yet are counted under the list, with a button to measure them.
- **Each folder has a checkbox,** all checked at first, and the footer says how many are checked and how much space they take.
- **"Clean up…" checks the checked folders again first** (`health_clean_check`): each one must still be a real folder inside its project (§1.1, §1.2), and git must not track any file in it. In a repository, that's asked with `git ls-files`; a project that is inside a larger repository, or whose repository git can't read, keeps its folders, because DevLab can't tell. Each folder is measured again; one with more than 2,000,000 entries stays, because its size would be too small.
- **The confirmation lists every folder that will move to the Recycle Bin or Trash,** with its size and the total, and separately the ones that stay, with why (§1.4). Nothing is moved before it's confirmed.
- **Moving (`health_clean`) checks each folder again,** right before it moves it, and moves its real (canonical) path, so a folder on the way that became a link meanwhile isn't followed. It moves only folders. It reports progress (`health://clean-progress`), and Cancel stops before the next folder; the folder being moved finishes. A folder that can't be moved stays where it is (§1.3), with the reason, and the others still move.
- **Afterwards,** DevLab measures the cleaned projects again, so the sizes are current, and says how much space was freed and what couldn't be moved. The folders can be restored from the Recycle Bin or Trash, and building the project creates them again.

## 6. Health page fixes (M36)
Added after using M34 and M35.
- **Many build folders.** A monorepo can have hundreds of build folders. A request may have up to 100,000 build folders over all its projects, with no limit for one project. Before, a project with more than 50 made "Measure all" fail for every project.
- **Search, filters and sorting.** The Disk view has a search box (name and path; every word must match, in any case), a "Show" filter (all, measured, not measured, old sizes, incomplete) and the number shown. Its column headers sort by name, size, build folders or when measured; clicking again flips the order. Projects without a size always come last, by name. The Cleanup view also has a search box (project and folder), and its headers sort by folder, size or activity.
- **Opening.** A project's name opens its page. Each row has a button that shows the project's folder, and in the Cleanup view the build folder, in Explorer or Finder (`reveal_path`, `files_reveal`).
- **The scroll position stays** when one project is measured. Before, the list jumped to the top, because the measured row moved to its place.

## 7. Triage: buckets and score (M37)
- **The Health page gets a third view, "Triage",** first and shown when the page opens. It sorts every project that isn't missing into one bucket, says why, and gives it a score. Nothing is changed here.
- **What DevLab reads from git** (`git_summary`, with the activity refresh): besides uncommitted and untracked files and the remote, the number of **commits that exist only here** (`git rev-list --count HEAD --branches --not --remotes`, on any local branch or a detached HEAD, up to 1,000), and the number of **stashes** (`git status --show-stash`). Only what the repository knows from its last fetch; DevLab doesn't fetch. Summaries stored before M37 don't have them, so they count as unknown until the next refresh.
- **Findings** are what could be lost if the folder were gone: not a git repository; git couldn't be read, or the commits couldn't be counted; no remote called "origin"; commits only here; uncommitted or untracked files; a stash.
- **Buckets**, from the activity status (§2) and the findings:
  - **Active:** Active or Recent. Its findings are shown, but they're normal while working.
  - **At risk:** Dormant or Stale, or activity not known yet, with at least one finding.
  - **Dormant:** Dormant, or activity not known yet, with no finding.
  - **Safe to archive:** Stale, with no finding: a repository with a remote, nothing uncommitted, no commits only here, no stash. Activity that isn't known yet is never safe.
- **The score,** from 0 to 100, says how safe the work is, whatever the activity: 100 minus 40 for no git, 30 for git that couldn't be read or counted, 25 for no remote, 25 for commits only here, 20 for uncommitted files, 10 for a stash; never below 0.
- **The view** shows the four buckets with their counts; each one filters the list, and more than one can be on. Missing projects are counted beside them. The list has the project (it opens the project's page), its bucket, score, findings and last activity, a search box (name and path) and sortable headers (name, bucket, score, activity); the lowest score comes first. The git facts are from the last activity refresh.

## 8. Archiving (M38)
Rules in [ADR-0016](decisions/0016-archiving-projects.md).
- **"Archive…"** is a button on each row of the Triage view. A dialog offers three ways, and says which one fits:
  - **Mark as archived:** only DevLab's list changes. Nothing on disk changes, so there's no confirmation.
  - **Move to the archive folder:** the folder is renamed into it, on the same drive only.
  - **Zip and move to the archive folder:** a zip is written there and checked, then the original folder moves to the Recycle Bin or Trash. Build folders are left out unless "Include build folders" is checked.
- **The archive folder** is shown in the dialog, with "Choose…". It opens the native folder picker from Rust, and must be inside a scan root and not a scan root itself (`archive_folder_choose`). A project can't be archived into a folder inside it, or one that it's already in. It's kept by Rust (`archive.json`).
- **"Check…"** asks Rust what would happen (`archive_check`): where the project goes, its size and number of files, what's left out, and why it can't be done (another drive, links a zip can't keep, a scan root, an open file). **The confirmation** lists exactly that (§1.4). Nothing moves before it's confirmed.
- **Archiving** (`archive_run`) checks everything again first. Zipping reports progress (`archive://progress`) and can be cancelled until the zip is checked; then the zip is removed to the trash and nothing else changes. Moving is one rename.
- **Afterwards** the project is marked as archived, with how and where (migration 7: `archived_at`, `archive_kind`, `archive_path`). A moved project gets its new path and scan root. A zipped one keeps its old path, and its folder is gone, so it's also marked missing: nothing opens it, and cleanup skips it. Triage shows it as archived, not missing.
- **Archived projects** are a fifth bucket in Triage, "Archived", and aren't in the others. Each row says where the project went, and has "Unarchive", which only clears the mark: a moved folder stays where it is, and a zip stays a zip, so that project stays missing until it's unzipped to its old place and refreshed. The projects list shows an "ARCHIVED" badge instead of "MISSING".

## 9. Dependencies (M39)
Rules in [ADR-0014](decisions/0014-registry-checks.md).
- **The Health page gets a fourth view, "Dependencies",** after Cleanup. It has a row for each project that isn't missing or archived and has a stack: the runtimes it asks for and when their support ends, its outdated and vulnerable packages from the last check, and when that was.
- **Runtimes need no network.** The stack providers read what a project asks for: Node.js from `.nvmrc`, `.node-version` or `engines.node` in `package.json` (the lowest major version it allows), .NET from its target frameworks. The dates when support ends are a table in each provider, as of DevLab's release; a version it doesn't know is "Unknown". Support that has ended is shown in red, one that ends within 180 days in amber. The version is read when the project is scanned (migration 8: `project_stacks.runtime_version`), so projects scanned before M39 need a rescan.
- **What can be checked:** npm and .NET projects. npm runs `npm outdated --json --long` and `npm audit --json`, through Node.js with npm's own file (ADR-0011), with scripts off, no update notice, and only the system's programs on its PATH. .NET runs `dotnet list package --outdated` and `--vulnerable --include-transitive`, with `--format json` and `--no-restore`, and the folder's only solution, or else its only project, named, so it only reads the project and its last restore, and builds and restores nothing; it needs the .NET SDK 9 or later. pnpm, Yarn, Bun and Cargo projects say that they can't be checked yet.
- **A check starts with a click.** Each checkable row has a checkbox; "Check…" opens **a confirmation** that lists, for each tool, the program and its commands, the registry it asks ("npm's registry, usually registry.npmjs.org", "NuGet, usually nuget.org"), that the project's or the user's settings can name another one, what is sent (the names and versions of the project's packages), and the projects. Projects that can't be checked are listed with why. Nothing runs before it's confirmed (§1.5).
- **Rust has the commands** (`deps_check`, in `src-tauri/src/deps/`). The webview sends the project, the stack's folder and the tool's id, never a program or arguments. The folder must be a folder inside the project (§1.1). Each command has 2 minutes and up to 16 MB of output; Cancel (`health_cancel`) stops the whole process tree, and the projects after it aren't checked. Rust returns what the tool wrote; the provider reads it. A tool that says it failed, such as without a lockfile, a restore or the network, is shown with its message.
- **Results are stored** in SQLite (`dependency_checks`, per project and stack folder) with when they were checked, and deleted with their project and by "Reset all data". A check older than 7 days, or than the project's last scan, is shown as "Old". Nothing is checked again by itself.
- **The list** has a search box (name and path), a "Show" filter (all, with findings, not checked, runtime ended or ending) and sortable headers (name, outdated, vulnerable, checked). "Packages…" on a checked row opens them: outdated ones with the version used, wanted and latest, and "Major" when the latest is a new major version; vulnerable ones with their severity, whether the project uses them directly, and the advisories. Links in advisories are shown as text, not opened.
- **Nothing installs, updates or fixes packages.**

## 10. Build and test records (M40)
Rules in [ADR-0015](decisions/0015-running-project-commands.md).
- **The Health page gets a fifth view, "Builds",** after Dependencies. It has a row for each project that isn't missing or archived and has a stack: its last build and its last test (passed, failed with the exit code, stopped, took over 20 minutes, or couldn't run), when they ran, and "Output…" for what they wrote.
- **What can run:** the `build` and `test` scripts of npm projects, as `npm run build` and `npm run test`, through Node.js with npm's own file (ADR-0011), and `dotnet build` and `dotnet test` in .NET projects, with the folder's only solution, or else its only project, named. The first stack of a project that can run something is used. A project without the scripts, and pnpm, Yarn, Bun and Cargo projects, say why they can't run yet.
- **Only in trusted repositories.** The trust is the same as for git (ADR-0008), and the native question about it now also says that DevLab can run the repository's build and test commands. A project that isn't trusted has "Trust…"; one that isn't a git repository can't be trusted, and says so.
- **A run starts with a click** on "Build…" or "Test…", which opens **a confirmation** with the command, the folder, what the npm scripts contain (also `pre<kind>` and `post<kind>`, which npm runs around it), and that this runs the project's own code, which can do anything the user can. Rust reads what would run (`run_plan`), and runs it only if it's still exactly what was confirmed (`run_start`); otherwise it asks again.
- **Rust has the commands** (`src-tauri/src/runs/`). The webview sends the project, the stack's folder, the tool's id and build or test, never a program or arguments. The folder must be a folder inside the project, and the project must be trusted. The command gets the user's own environment, so the build finds its tools as in a terminal. One runs at a time in the whole app.
- **Secrets are hidden** in the output before it reaches the page or the database: the values of environment variables whose names say they are secret (such as `GITHUB_TOKEN` or `NPM_CONFIG__AUTH`), text that looks like a known kind of token or a bearer token, and passwords in URLs. This can't find every secret.
- **While it runs,** a dialog streams the first 2,000 lines of its output (`run://output`) and has Stop, which ends the whole process tree (`health_cancel`). It can't be closed while it runs. After 20 minutes it is stopped.
- **The result is stored** in SQLite (`project_runs`, the last build and the last test of each stack folder): the command, when it started, how long it took, the outcome, the exit code and the last 200 lines of output, which Rust keeps however long the output is. A run whose program couldn't be found, such as without Node.js, is stored as "Couldn't run". It is deleted with its project and by "Reset all data". The output stays on this computer.
- **The list** has a search box (name and path) and is sorted by name.

## 11. Project health and choice icons (M41)
Asked for by the user after Phase 7.
- **Each project's page gets a Health tab,** after AI Context (`?tab=health`). It shows that project's part of each Health view, with the same rules and confirmations as the Health page:
  - **Triage:** its bucket with what it means, and its score worked out: 100, each finding with what it means and the points it takes off, and the result. An active project with findings says why it isn't called at risk yet; an at-risk one says what would be lost and how to make it safe.
  - **Disk usage:** the total, the files, the build folders, and when it was measured, with "Measure" (only reads).
  - **Cleanup:** each measured build folder with its size and a checkbox; "Clean up…" checks them and shows the same confirmation before they move to the trash. It measures again afterwards.
  - **Dependencies:** its runtimes, what the last check found, "Check packages…" with the same confirmation that names the registry, and "Packages…".
  - **Builds and tests:** the last build and test, "Trust…", "Build…" and "Test…" with the same confirmation, and their output.
  - A project whose folder can't be used (its scan root was removed, or it was zipped) only shows Triage, with why.
- **The Triage view explains itself:** "What “at risk” and the score mean" opens the buckets with what each means, and the score: it starts at 100, each finding takes points off (not in git 40, git not checked 30, no remote 25, commits only here 25, uncommitted files 20, stashes 10), and it doesn't go below 0. The same explanation is on each project's Triage panel.
- **Every stack builder choice has an icon,** from `public/stack-icons/`: Tailwind CSS and Bootstrap, Material UI, Chakra UI, Mantine and shadcn/ui, ESLint, Prettier, Biome and Zod, pnpm and Yarn. "No CSS framework" shows CSS3 and "npm", the default package manager, shows npm. A Rust test checks that every choice has an icon and that both files exist.

## 12. Later milestones
Completed at the start of each one.

## 13. Acceptance criteria
1. Every rule in §1 has tests that try to break it, on Windows and macOS.
2. Measuring 500 projects with their build folders doesn't block the app, can be cancelled, and never follows a link.
3. Nothing is deleted, moved or sent without a confirmation that says exactly what happens.
4. Phase 5's stack builder and everything before it still work, with the same results.
5. The new screens are fully usable by keyboard, axe finds no AA problems in either theme, and they work in a 960×600 window.
6. Lint, typecheck and all tests pass in CI on Windows and macOS, and locally before each PR. No test in CI needs the network.
