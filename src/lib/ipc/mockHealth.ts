import { emit } from "@tauri-apps/api/event";
import { z } from "zod";

/** Measuring in the browser build. Sizes come from the path, so they're always the same. */

/** Set in localStorage: how long measuring takes, in ms, so it can be cancelled. */
const SLOW_KEY = "devlab.mock.healthSlow";
/** Set in localStorage: a path whose project can't be measured. */
const FAIL_KEY = "devlab.mock.healthFails";
/** Set in localStorage: "<project path>/<folder>" with files that git tracks. */
const TRACKED_KEY = "devlab.mock.cleanTracked";
/** Set in localStorage: "<project path>/<folder>" that can't be moved to the trash. */
const MOVE_FAILS_KEY = "devlab.mock.cleanFails";

const projectsSchema = z.array(z.object({ path: z.string(), artifacts: z.array(z.string()) }));
const requestSchema = z.object({ measureId: z.string(), projects: projectsSchema });
const cleanSchema = z.object({ cleanId: z.string(), projects: projectsSchema });

const MB = 1024 * 1024;

function sizeOf(text: string): number {
  let hash = 0;
  for (const char of text) hash = (hash * 31 + char.charCodeAt(0)) % 997;
  return (hash + 3) * MB;
}

export function createMockHealth() {
  const running = new Map<string, { cancelled: boolean }>();
  /** "<project path>/<folder>" of the folders moved to the trash. */
  const moved = new Set<string>();
  const folderSize = (key: string) => sizeOf(key) * 2;

  /** Both cleanup commands: each folder gets a result, or none after a cancel. */
  async function eachFolder(
    args: unknown,
    action: (key: string) => {
      bytes: number | null;
      error: { code: string; message: string } | null;
    },
  ) {
    const { cleanId, projects } = cleanSchema.parse(args);
    const state = { cancelled: false };
    running.set(cleanId, state);
    try {
      const slow = Number(localStorage.getItem(SLOW_KEY) ?? "0");
      const total = projects.reduce((sum, p) => sum + p.artifacts.length, 0);
      let done = 0;
      const results = [];
      for (const project of projects) {
        const folders = [];
        for (const path of project.artifacts) {
          // Like Rust: Cancel stops before the next folder, and the current one finishes.
          if (state.cancelled) break;
          if (slow > 0) await new Promise((resolve) => setTimeout(resolve, slow));
          const key = `${project.path}/${path}`;
          const missing = moved.has(key);
          folders.push({
            path,
            ...(missing
              ? { bytes: null, error: { code: "NOT_FOUND", message: "It's gone already." } }
              : localStorage.getItem(TRACKED_KEY) === key
                ? {
                    bytes: null,
                    error: {
                      code: "CONFLICT",
                      message: "Git tracks files in it, so it's more than build output.",
                    },
                  }
                : action(key)),
          });
          done += 1;
          await emit("health://clean-progress", { cleanId, done, total });
        }
        results.push({ path: project.path, error: null, folders });
      }
      return results;
    } finally {
      running.delete(cleanId);
    }
  }

  return {
    async measure(args: unknown) {
      const { measureId, projects } = requestSchema.parse(args);
      const state = { cancelled: false };
      running.set(measureId, state);
      try {
        const slow = Number(localStorage.getItem(SLOW_KEY) ?? "0");
        const results = [];
        for (const [index, project] of projects.entries()) {
          await emit("health://progress", {
            measureId,
            projectIndex: index,
            projectCount: projects.length,
            entries: (index + 1) * 5000,
          });
          if (slow > 0) await new Promise((resolve) => setTimeout(resolve, slow));
          if (state.cancelled) break;
          if (localStorage.getItem(FAIL_KEY) === project.path) {
            results.push({
              path: project.path,
              measurement: null,
              error: { code: "NOT_FOUND", message: "The project's folder is gone." },
            });
            continue;
          }
          // Like Rust: a folder that is gone is left out.
          const artifacts = project.artifacts
            .filter((path) => !moved.has(`${project.path}/${path}`))
            .map((path) => ({ path, bytes: folderSize(`${project.path}/${path}`) }));
          const own = sizeOf(project.path);
          results.push({
            path: project.path,
            measurement: {
              totalBytes: own + artifacts.reduce((sum, a) => sum + a.bytes, 0),
              files: 1200,
              artifacts,
              unreadable: 0,
              links: 0,
              truncated: false,
              cancelled: false,
            },
            error: null,
          });
        }
        return results;
      } finally {
        running.delete(measureId);
      }
    },
    check(args: unknown) {
      return eachFolder(args, (key) => ({ bytes: folderSize(key), error: null }));
    },
    clean(args: unknown) {
      return eachFolder(args, (key) => {
        if (localStorage.getItem(MOVE_FAILS_KEY) === key) {
          return {
            bytes: null,
            error: {
              code: "IO",
              message:
                "Couldn't move this to the Recycle Bin, so nothing was deleted. It may be open in another program.",
            },
          };
        }
        moved.add(key);
        return { bytes: null, error: null };
      });
    },
    cancel(args: unknown) {
      // Measuring and both cleanup commands are cancelled with the same id.
      const { measureId } = z.object({ measureId: z.string() }).parse(args);
      const state = running.get(measureId);
      if (state) state.cancelled = true;
      return state !== undefined;
    },
  };
}
