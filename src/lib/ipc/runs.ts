import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { z } from "zod";
import type { RunKind } from "@/core/providers/types";
import { call } from "./call";

/** Build and test commands of trusted projects (ADR-0015, SPEC-phase-7.md §10). */

export interface RunRequest {
  /** The project's absolute path. */
  path: string;
  /** The stack's folder, relative to the project. */
  root: string;
  tool: string;
  kind: RunKind;
}

const planSchema = z.object({
  commandLine: z.string(),
  /** The npm scripts that run, in order, such as `prebuild`, `build` and `postbuild`. */
  scripts: z.array(z.object({ name: z.string(), command: z.string() })),
  target: z.string().nullable(),
});

export type RunPlan = z.infer<typeof planSchema>;

const finishedSchema = z.object({
  outcome: z.enum(["passed", "failed", "stopped", "timed-out"]),
  exitCode: z.number().int().nullable(),
  durationMs: z.number().int().nonnegative(),
  /** The last lines, with secrets hidden by Rust. */
  lastLines: z.array(z.string()),
});

export type RunFinished = z.infer<typeof finishedSchema>;

const lineSchema = z.object({ runId: z.string(), line: z.string() });

export const RUN_OUTPUT_EVENT = "run://output";

/** What would run, read again by Rust. Runs nothing. */
export function planRun(request: RunRequest): Promise<RunPlan> {
  return call("run_plan", planSchema, { request });
}

/** Runs it, only in a trusted project, and only if `confirmed` is still what would run. */
export function startRun(
  runId: string,
  request: RunRequest,
  confirmed: RunPlan,
): Promise<RunFinished> {
  return call("run_start", finishedSchema, { runId, request, confirmed });
}

export function onRunOutput(handler: (runId: string, line: string) => void): Promise<UnlistenFn> {
  return listen<unknown>(RUN_OUTPUT_EVENT, (event) => {
    const parsed = lineSchema.safeParse(event.payload);
    if (parsed.success) handler(parsed.data.runId, parsed.data.line);
  });
}
