import { emit } from "@tauri-apps/api/event";
import { z } from "zod";

/** Builds and tests in the browser build (SPEC-phase-7.md §10). Nothing runs; fixed output. */

/** Set in localStorage: the build fails with exit code 2. */
const FAIL_KEY = "devlab.mock.runFails";
/** Set in localStorage: how long a run takes, in ms, so it can be stopped. */
const SLOW_KEY = "devlab.mock.runSlow";

const SCRIPTS: Record<string, Record<string, string>> = {
  "/mock/projects/web-app": { build: "tsc -b && vite build" },
};

const requestSchema = z.object({
  path: z.string(),
  root: z.string(),
  tool: z.string(),
  kind: z.enum(["build", "test"]),
});

function rejectWith(code: string, message: string): never {
  // eslint-disable-next-line @typescript-eslint/only-throw-error
  throw { code, message };
}

export function createMockRuns(isTrusted: (path: string) => boolean) {
  const running = new Map<string, { stopped: boolean }>();
  let busy = false;

  function plan(args: unknown) {
    const request = requestSchema.parse(z.object({ request: z.unknown() }).parse(args).request);
    if (request.tool === "dotnet") {
      return { commandLine: `dotnet ${request.kind}`, script: null, target: null };
    }
    if (request.tool !== "npm")
      rejectWith("INVALID_INPUT", "DevLab can't run commands in this kind of project.");
    const script = SCRIPTS[request.path]?.[request.kind];
    if (script === undefined)
      rejectWith("NOT_FOUND", `This project has no ${request.kind} script.`);
    return { commandLine: `npm run ${request.kind}`, script, target: null };
  }

  return {
    plan,
    async start(args: unknown) {
      const { runId, confirmed } = z
        .object({ runId: z.string(), confirmed: z.unknown() })
        .parse(args);
      const request = requestSchema.parse(z.object({ request: z.unknown() }).parse(args).request);
      if (!isTrusted(request.path)) {
        rejectWith("NOT_TRUSTED", "DevLab may not change this repository until you trust it.");
      }
      if (JSON.stringify(plan(args)) !== JSON.stringify(confirmed)) {
        rejectWith("CONFLICT", "What would run changed since you confirmed it. Look at it again.");
      }
      if (busy)
        rejectWith("CONFLICT", "Another build or test is running. Stop it or wait for it first.");
      busy = true;
      const state = { stopped: false };
      running.set(runId, state);
      const started = Date.now();
      try {
        const slow = Number(localStorage.getItem(SLOW_KEY) ?? "0");
        const lines = [
          "> tsc -b && vite build",
          "vite v7 building for production...",
          "✓ 42 modules transformed.",
        ];
        for (const line of lines) {
          // Waits in small steps, so Stop works soon.
          const until = Date.now() + slow / lines.length;
          while (Date.now() < until && !state.stopped) {
            await new Promise((resolve) => setTimeout(resolve, 50));
          }
          if (state.stopped)
            return { outcome: "stopped", exitCode: null, durationMs: Date.now() - started };
          await emit("run://output", { runId, line });
        }
        if (localStorage.getItem(FAIL_KEY) !== null) {
          await emit("run://output", {
            runId,
            line: "error TS2322: Type 'string' is not assignable.",
          });
          return { outcome: "failed", exitCode: 2, durationMs: Date.now() - started };
        }
        await emit("run://output", { runId, line: "built in 1.20s" });
        return { outcome: "passed", exitCode: 0, durationMs: Date.now() - started };
      } finally {
        running.delete(runId);
        busy = false;
      }
    },
    /** Shares `health_cancel` with measuring, cleanup, archiving and checks. */
    cancel(id: string) {
      const state = running.get(id);
      if (state) state.stopped = true;
      return state !== undefined;
    },
  };
}
