import { mockIPC } from "@tauri-apps/api/mocks";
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
  "/mock/projects/web-app/package.json": JSON.stringify({ name: "web-app" }),
  "/mock/projects/web-app/README.md": "# Web app\n\nA mock project for the browser build.",
  "/mock/projects/api/Api.csproj": '<Project Sdk="Microsoft.NET.Sdk.Web" />',
};

const HOUR = 3_600_000;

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

export function installMockIpc(): void {
  let roots: MockRoot[] = [];
  let added = 0;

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

        case "scan_cancel":
          return false;
        case "scan_roots": {
          const now = Date.now();
          const rootIds = Array.isArray(args["rootIds"]) ? args["rootIds"] : [];
          const scanned = roots.filter((root) => rootIds.includes(root.id));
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
          const content = MOCK_FILES[path];
          if (content === undefined) rejectWith("NOT_FOUND", "Couldn't read the file.");
          return { path, content, truncated: false, sizeBytes: content.length };
        }
        case "fs_stat": {
          const paths: unknown[] = Array.isArray(args["paths"]) ? args["paths"] : [];
          return paths.map((raw) => {
            const path = String(raw);
            if (!isInside(path, roots)) rejectWith("NOT_ALLOWED", "Outside the allowed folders.");
            const content = MOCK_FILES[path];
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
