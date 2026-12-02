import { emit } from "@tauri-apps/api/event";
import { z } from "zod";

/** Measuring in the browser build. Sizes come from the path, so they're always the same. */

/** Set in localStorage: how long measuring takes, in ms, so it can be cancelled. */
const SLOW_KEY = "devlab.mock.healthSlow";
/** Set in localStorage: a path whose project can't be measured. */
const FAIL_KEY = "devlab.mock.healthFails";

const requestSchema = z.object({
  measureId: z.string(),
  projects: z.array(z.object({ path: z.string(), artifacts: z.array(z.string()) })),
});

const MB = 1024 * 1024;

function sizeOf(text: string): number {
  let hash = 0;
  for (const char of text) hash = (hash * 31 + char.charCodeAt(0)) % 997;
  return (hash + 3) * MB;
}

export function createMockHealth() {
  const running = new Map<string, { cancelled: boolean }>();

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
          const artifacts = project.artifacts.map((path) => ({
            path,
            bytes: sizeOf(`${project.path}/${path}`) * 2,
          }));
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
    cancel(args: unknown) {
      const { measureId } = z.object({ measureId: z.string() }).parse(args);
      const state = running.get(measureId);
      if (state) state.cancelled = true;
      return state !== undefined;
    },
  };
}
