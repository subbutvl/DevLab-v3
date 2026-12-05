import { emit } from "@tauri-apps/api/event";
import { mockIPC } from "@tauri-apps/api/mocks";
import { findMockContext } from "./mockContext";
import { createMockDesktop } from "./mockDesktop";
import { createMockFiles } from "./mockFiles";
import { createMockGit } from "./mockGit";
import { createMockArchive } from "./mockArchive";
import { createMockDeps } from "./mockDeps";
import { createMockRuns } from "./mockRuns";
import { createMockHealth } from "./mockHealth";
import { LIBRARY_PROJECT } from "./library";
import { createMockLibrary } from "./mockLibrary";
import { createMockScaffold } from "./mockScaffold";
import { mockTools } from "./mockTools";
import { handleMockSql } from "./mockSql";

/**
 * Fake backend for `pnpm dev` (browser only) and Playwright. Mirrors the Rust commands
 * in src-tauri/src/commands/ with an in-memory allowlist and a tiny fake file system.
 * It starts with no scan roots, like a fresh install, so the app opens on onboarding.
 * The first "Add folder" adds /mock/projects, which holds two mock projects. The second
 * adds /mock/many, which holds 1,000 (SPEC-phase-1.md §12, criterion 8).
 */

interface MockRoot {
  id: string;
  path: string;
}

const MOCK_FILES: Record<string, string> = {
  "/mock/projects/web-app/package.json": JSON.stringify({
    name: "@mock/storefront",
    version: "1.4.0",
    scripts: { dev: "vite", build: "tsc -b && vite build" },
    dependencies: { react: "^19.0.0", zod: "^4.0.0" },
    devDependencies: { typescript: "^6.0.0" },
  }),
  "/mock/projects/web-app/README.md": `# Web app

A mock project for the browser build.

[![Build](https://example.com/badge.svg)](https://example.com/build)
![Screenshot](https://example.com/screenshot.png)

See [the website](https://example.com/docs), [usage](#usage) or [the guide](docs/guide.md).
Never open [this](javascript:alert(1)).

<script>window.pwned = true</script>
<img src="x" onerror="window.pwned = true">

| Command | What it does |
| ------- | ------------ |
| \`dev\` | Starts the app |

- [x] Built
- [ ] Shipped

## Usage

\`\`\`ts
// Adds two numbers
export const add = (a: number, b: number): number => a + b; // "text"
\`\`\`
`,
  "/mock/projects/api/Api.csproj":
    '<Project Sdk="Microsoft.NET.Sdk.Web"><PropertyGroup><TargetFramework>net6.0</TargetFramework></PropertyGroup></Project>',
};

const HOUR = 3_600_000;

/** Set this in localStorage to act as if git weren't installed. */
const NO_GIT_KEY = "devlab.mock.noGit";

function mockGitSummary(path: string) {
  const base = {
    branch: "main",
    detached: false,
    lastCommitMessage: "Update the page",
    dirtyCount: 0,
    untrackedCount: 0,
    remoteUrl: null,
    ahead: 0,
    behind: 0,
    unpushedCount: 0,
    stashCount: 0,
    newestChangeMs: null,
  };
  if (path === "/mock/projects/web-app") {
    return {
      ...base,
      branch: "feature/login",
      lastCommitMs: Date.now() - 3 * 24 * HOUR,
      dirtyCount: 1,
      untrackedCount: 2,
      remoteUrl: "https://example.com/web-app.git",
      ahead: 2,
      unpushedCount: 2,
      newestChangeMs: Date.now() - 2 * HOUR,
    };
  }
  const number = /^\/mock\/many\/project-(\d+)$/.exec(path)?.[1];
  if (number === undefined) return null;
  // Some of each kind for the Triage view (SPEC-phase-7.md §7): no remote, commits only
  // here, a stash, and clean ones that are pushed.
  const n = Number(number);
  return {
    ...base,
    lastCommitMs: Date.now() - (n + 10) * 24 * HOUR,
    remoteUrl: n % 4 === 0 ? null : `https://example.com/project-${number}.git`,
    unpushedCount: n % 5 === 1 ? 3 : 0,
    stashCount: n % 7 === 3 ? 1 : 0,
  };
}

/** Build folders of the mock projects, so the scan finds some (SPEC-phase-7.md §5). */
const MOCK_DIRS = new Set([
  "/mock/projects/api/bin",
  "/mock/projects/api/obj",
  "/mock/projects/web-app/node_modules",
  "/mock/projects/web-app/dist",
]);

/** Set this in localStorage to the path of a project whose folder should be gone. */
const MISSING_KEY = "devlab.mock.missing";

function rejectIfMissing(path: string): void {
  if (localStorage.getItem(MISSING_KEY) === path) rejectWith("NOT_FOUND", "The folder is gone.");
}

/** Set this in localStorage to make every launch fail. */
const LAUNCH_FAILS_KEY = "devlab.mock.launchFails";
/** What was launched, as a JSON list in sessionStorage, for the e2e tests. */
const LAUNCHES_KEY = "devlab.mock.launches";

function mockApp(id: string, label: string, kind: string, installed: boolean) {
  const command = installed ? `C:\\Apps\\${id}.exe` : null;
  return { id, label, kind, custom: false, installed, command };
}

const MOCK_APPS = [
  mockApp("vscode", "VS Code", "editor", true),
  mockApp("cursor", "Cursor", "editor", true),
  mockApp("rider", "Rider", "editor", false),
  mockApp("windows-terminal", "Windows Terminal", "terminal", true),
  mockApp("powershell", "PowerShell", "terminal", true),
];

function recordLaunch(launch: string): null {
  if (localStorage.getItem(LAUNCH_FAILS_KEY) !== null) {
    rejectWith("LAUNCH_FAILED", "Couldn't start the program.");
  }
  const launches: unknown = JSON.parse(sessionStorage.getItem(LAUNCHES_KEY) ?? "[]");
  const list: unknown[] = Array.isArray(launches) ? launches : [];
  sessionStorage.setItem(LAUNCHES_KEY, JSON.stringify([...list, launch]));
  return null;
}

function rejectWith(code: string, message: string): never {
  // Rejects with the same plain { code, message } shape Rust sends.
  // eslint-disable-next-line @typescript-eslint/only-throw-error
  throw { code, message };
}

function isInside(path: string, roots: MockRoot[]): boolean {
  return roots.some((root) => path === root.path || path.startsWith(`${root.path}/`));
}

function str(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== "string") rejectWith("INVALID_INPUT", `Missing "${key}".`);
  return value;
}

function strings(args: Record<string, unknown>, key: string): string[] {
  const value = args[key];
  return Array.isArray(value) ? value.map(String) : [];
}

export function installMockIpc(): void {
  let roots: MockRoot[] = [];
  let added = 0;
  let customApps: ReturnType<typeof mockApp>[] = [];
  const files = createMockFiles(MOCK_FILES);
  const git = createMockGit();
  const libraryGit = createMockGit({ library: true });
  /** New projects, by their path. */
  const freshGit = new Map<string, ReturnType<typeof createMockGit>>();
  const repo = (args: Record<string, unknown>) =>
    args["project"] === LIBRARY_PROJECT ? libraryGit : (freshGit.get(str(args, "project")) ?? git);
  const desktop = createMockDesktop();
  const library = createMockLibrary();
  const health = createMockHealth();
  const archive = createMockArchive();
  const deps = createMockDeps();
  const runs = createMockRuns((path) => git.isTrusted(path));
  const scaffold = createMockScaffold((id) => roots.find((root) => root.id === id)?.path);
  // Tests send the events that Rust would send, such as from the tray.
  window.addEventListener("devlab-mock-event", (event) => {
    if (!(event instanceof CustomEvent)) return;
    const detail: unknown = event.detail;
    if (Array.isArray(detail)) void emit(String(detail[0]), detail[1]);
  });

  mockIPC(
    (cmd, payload) => {
      const args: Record<string, unknown> =
        payload &&
        !Array.isArray(payload) &&
        !(payload instanceof ArrayBuffer) &&
        !(payload instanceof Uint8Array)
          ? { ...payload }
          : {};
      switch (cmd) {
        case "plugin:app|version":
          return "0.1.0-mock";

        case "plugin:sql|execute":
        case "plugin:sql|select":
          return handleMockSql(cmd, payload);

        case "roots_list":
          return roots;
        case "roots_add": {
          added += 1;
          const root =
            added === 1
              ? { id: "mock-root", path: "/mock/projects" }
              : added === 2
                ? { id: "mock-many", path: "/mock/many" }
                : { id: `mock-root-${added}`, path: `/mock/added-${added}` };
          roots = [...roots, root];
          return root;
        }
        case "roots_remove": {
          const id = str(args, "id");
          if (!roots.some((root) => root.id === id)) rejectWith("NOT_FOUND", "No such root.");
          roots = roots.filter((root) => root.id !== id);
          return null;
        }

        case "git_version":
          return localStorage.getItem(NO_GIT_KEY) === null ? "2.56.1" : null;
        case "git_summary": {
          const path = str(args, "path");
          if (!isInside(path, roots)) rejectWith("NOT_ALLOWED", "Outside the allowed folders.");
          return mockGitSummary(path);
        }
        case "git_changes":
          return repo(args).changes(str(args, "project"));
        case "git_diff": {
          const original = args["original"];
          return repo(args).diff(
            str(args, "path"),
            typeof original === "string" ? original : null,
            args["staged"] === true,
          );
        }
        case "git_history_start":
          return repo(args).historyStart(args["all"] === true);
        case "git_log":
          return repo(args).log(strings(args, "start"), Number(args["skip"]));
        case "git_commit_info":
          return repo(args).commitInfo(str(args, "hash"));
        case "git_commit_diff": {
          const original = args["original"];
          return repo(args).diff(
            str(args, "path"),
            typeof original === "string" ? original : null,
            true,
          );
        }
        case "git_init": {
          const path = str(args, "project");
          if (!isInside(path, roots)) rejectWith("NOT_ALLOWED", "Outside the allowed folders.");
          if (localStorage.getItem("devlab.mock.gitInitFails") !== null) {
            rejectWith("GIT_FAILED", "Git couldn't set up the folder.");
          }
          if (freshGit.has(path))
            rejectWith("CONFLICT", "This folder is already a git repository.");
          freshGit.set(path, createMockGit({ fresh: true }));
          sessionStorage.setItem("devlab.mock.gitInit", path);
          return null;
        }
        case "git_stage":
          return repo(args).stage(str(args, "project"), strings(args, "paths"));
        case "git_unstage":
          return repo(args).unstage(str(args, "project"), strings(args, "paths"));
        case "git_commit":
          return repo(args).commit(str(args, "project"), str(args, "subject"));
        case "library_state":
          return library.state();
        case "library_create":
          return library.create();
        case "library_choose":
          return library.choose();
        case "library_forget":
          return library.forget();
        case "library_reveal":
          return recordLaunch("reveal library");
        case "library_items":
          return library.items();
        case "library_open":
          return library.open(str(args, "path"));
        case "library_save":
          return library.save(str(args, "path"), str(args, "text"), str(args, "expected"));
        case "library_add":
          return library.add(args["item"]);
        case "library_trash":
          return library.trash(str(args, "type"), str(args, "slug"));
        case "library_history":
          return library.history(str(args, "path"));
        case "kits_list":
          return library.kits();
        case "kits_save": {
          const expected = args["expected"];
          return library.saveKit(
            str(args, "slug"),
            str(args, "json"),
            typeof expected === "string" ? expected : null,
          );
        }
        case "kits_trash":
          return library.trashKit(str(args, "slug"));
        case "kits_sources":
          return library.sources(strings(args, "paths"));
        case "kits_apply":
          return files.applyKit(args["files"]);
        case "kits_save_manifest":
          return files.saveManifest(str(args, "text"), args["expected"]);
        case "library_remote":
          return library.remote();
        case "library_set_remote":
          return library.setRemote(str(args, "url"), libraryGit.isTrusted(LIBRARY_PROJECT));
        case "library_diff":
          return library.diff(str(args, "hash"));
        case "context_find":
          return findMockContext(str(args, "project"), args["patterns"]);
        case "desktop_state":
          return desktop.state();
        case "desktop_set_shortcut": {
          const shortcut = args["shortcut"];
          return desktop.setShortcut(typeof shortcut === "string" ? shortcut : null);
        }
        case "desktop_set_tray":
          return desktop.setTray(args["tray"] === true, args["keepRunning"] === true);
        case "desktop_set_projects":
          return desktop.setProjects(args["projects"]);
        case "watch_start":
          return desktop.watch(str(args, "project"));
        case "watch_stop":
          return desktop.unwatch(str(args, "project"));
        case "git_refs":
          return repo(args).refs();
        case "git_fetch":
          return repo(args).fetch(str(args, "project"));
        case "git_pull":
          return repo(args).pull(str(args, "project"));
        case "git_push":
          return repo(args).push(str(args, "project"), str(args, "branch"), args["first"] === true);
        case "git_cancel":
          return repo(args).cancel();
        case "git_switch": {
          const confirmed = args["confirmed"] === true;
          return repo(args).switchTo(str(args, "project"), str(args, "reference"), confirmed);
        }
        case "git_branch_create":
          return repo(args).create(str(args, "project"), str(args, "name"));
        case "git_trust":
          return repo(args).trust(str(args, "project"));
        case "git_trusted_list":
          return git.trustedList();
        case "git_untrust":
          return git.untrust(str(args, "path"));
        case "activity_newest_mtime": {
          const path = str(args, "path");
          if (!isInside(path, roots)) rejectWith("NOT_ALLOWED", "Outside the allowed folders.");
          return Date.now() - 10 * 24 * HOUR;
        }
        case "project_inspect": {
          const path = str(args, "path");
          if (!isInside(path, roots)) rejectWith("NOT_ALLOWED", "Outside the allowed folders.");
          rejectIfMissing(path);
          const marker = {
            "/mock/projects/web-app": "package.json",
            "/mock/projects/api": "Api.csproj",
          };
          const found = Object.entries(marker).find(([project]) => project === path)?.[1];
          return {
            markersFound: found ? [found] : [],
            hasGit: mockGitSummary(path) !== null,
            dirMtimeMs: Date.now() - 40 * 24 * HOUR,
          };
        }

        case "files_list":
          return files.list(str(args, "folder"));
        case "files_open":
          return files.open(str(args, "file"));
        case "files_save": {
          const expected = args["expected"];
          return files.save(
            str(args, "file"),
            str(args, "text"),
            typeof expected === "string" ? expected : null,
          );
        }
        case "files_create":
          return files.create(str(args, "folder"), str(args, "name"), str(args, "kind"));
        case "files_rename":
          return files.rename(str(args, "path"), str(args, "name"));
        case "files_contents":
          return files.contents(str(args, "path"));
        case "files_trash":
          return files.trash(str(args, "path"));
        case "files_set_unsaved":
          sessionStorage.setItem("devlab.mock.unsaved", JSON.stringify(args["file"] ?? null));
          return null;
        case "files_reveal":
          return recordLaunch(`reveal ${str(args, "project")}/${str(args, "file")}`);

        case "project_locate":
          // Stands in for the native folder picker.
          return { rootId: "mock-root", path: "/mock/projects/moved" };

        case "link_open":
          return recordLaunch(`link ${str(args, "url")}`);

        case "health_measure":
          return health.measure(args);
        case "health_cancel":
          return (
            health.cancel(args) ||
            archive.cancel(str(args, "measureId")) ||
            deps.cancel(str(args, "measureId")) ||
            runs.cancel(str(args, "measureId"))
          );
        case "health_clean_check":
          return health.check(args);
        case "health_clean":
          return health.clean(args);
        case "archive_folder_get":
          return archive.getFolder();
        case "archive_folder_choose":
          return archive.chooseFolder();
        case "archive_check":
          return archive.check(args);
        case "archive_run":
          return archive.run(args);
        case "deps_check":
          return deps.check(args);
        case "run_plan":
          return runs.plan(args);
        case "run_start":
          return runs.start(args);

        case "scaffold_catalog":
          return scaffold.catalog();
        case "scaffold_plan":
          return scaffold.plan(args["project"]);
        case "scaffold_create":
          return scaffold.create(args["project"]);
        case "scaffold_cancel":
          return scaffold.cancel();
        case "scaffold_reveal_leftover":
          return recordLaunch(`reveal leftover ${str(args, "id")}`);
        case "scaffold_trash_leftover":
          return scaffold.trash(str(args, "id"));
        case "tools_list":
          return mockTools();
        case "apps_list":
          return [...MOCK_APPS, ...customApps];
        case "apps_add_custom": {
          // Stands in for the native file picker and confirmation.
          const id = `custom-${customApps.length + 1}`;
          const app = mockApp(id, str(args, "label"), str(args, "kind"), true);
          customApps = [...customApps, { ...app, custom: true }];
          return true;
        }
        case "apps_remove_custom":
          customApps = customApps.filter((app) => app.id !== args["id"]);
          return null;
        case "launch_editor":
          return recordLaunch(`editor ${str(args, "editorId")} ${str(args, "path")}`);
        case "launch_terminal":
          return recordLaunch(`terminal ${str(args, "terminalId")} ${str(args, "path")}`);
        case "reveal_path":
          return recordLaunch(`reveal ${str(args, "path")}`);

        case "data_folder":
          return "C:\\Users\\me\\AppData\\Roaming\\com.devlab.desktop";
        case "data_folder_reveal":
          return recordLaunch("reveal data folder");
        case "data_reset":
          archive.reset();
          roots = [];
          customApps = [];
          git.reset();
          libraryGit.reset();
          desktop.reset();
          library.forget();
          return null;

        case "scan_cancel":
          return false;
        case "scan_roots": {
          const now = Date.now();
          const requested = JSON.stringify(args["roots"]);
          const scanned = roots.filter((root) => requested.includes(`"${root.id}"`));
          return {
            cancelled: false,
            candidates: scanned.flatMap((root) =>
              root.id === "mock-root"
                ? [
                    {
                      rootId: root.id,
                      path: `${root.path}/api`,
                      markersFound: ["Api.csproj"],
                      hasGit: false,
                      dirMtimeMs: now - 40 * 24 * HOUR,
                    },
                    {
                      rootId: root.id,
                      path: `${root.path}/web-app`,
                      markersFound: ["package.json"],
                      hasGit: true,
                      dirMtimeMs: now - 2 * HOUR,
                    },
                  ]
                : root.id === "mock-many"
                  ? Array.from({ length: 1_000 }, (_, index) => ({
                      rootId: root.id,
                      path: `${root.path}/project-${String(index + 1).padStart(4, "0")}`,
                      markersFound: [],
                      hasGit: true,
                      dirMtimeMs: now - (index + 100) * 24 * HOUR,
                    }))
                  : [],
            ),
          };
        }

        case "fs_read_text": {
          const path = str(args, "path");
          if (!isInside(path, roots)) rejectWith("NOT_ALLOWED", "Outside the allowed folders.");
          const inProject = path.replace("/mock/projects/web-app/", "");
          const content = inProject === path ? MOCK_FILES[path] : files.read(inProject);
          if (content === undefined) rejectWith("NOT_FOUND", "Couldn't read the file.");
          return { path, content, truncated: false, sizeBytes: content.length };
        }
        case "fs_stat": {
          const paths: unknown[] = Array.isArray(args["paths"]) ? args["paths"] : [];
          return paths.map((raw) => {
            const path = String(raw);
            if (!isInside(path, roots)) rejectWith("NOT_ALLOWED", "Outside the allowed folders.");
            const content = MOCK_FILES[path];
            if (MOCK_DIRS.has(path)) {
              return {
                path,
                exists: true,
                isDir: true,
                isFile: false,
                sizeBytes: null,
                modifiedMs: Date.now() - HOUR,
              };
            }
            return {
              path,
              exists: content !== undefined,
              isDir: false,
              isFile: content !== undefined,
              sizeBytes: content?.length ?? null,
              modifiedMs: content === undefined ? null : Date.now() - HOUR,
            };
          });
        }

        default:
          return rejectWith("NOT_FOUND", `Mock IPC: no handler for "${cmd}".`);
      }
    },
    { shouldMockEvents: true },
  );
}
