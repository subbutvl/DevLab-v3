import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { z } from "zod";
import { call } from "./call";
import { appErrorSchema } from "./errors";

/** Disk sizes of projects and their build folders (SPEC-phase-7.md §4). */

const bytes = z.number().int().nonnegative();

export const measurementSchema = z.object({
  totalBytes: bytes,
  files: bytes,
  artifacts: z.array(z.object({ path: z.string(), bytes })),
  unreadable: bytes,
  links: bytes,
  truncated: z.boolean(),
  cancelled: z.boolean(),
});

export type Measurement = z.infer<typeof measurementSchema>;

const projectSizeSchema = z.object({
  path: z.string(),
  measurement: measurementSchema.nullable(),
  error: appErrorSchema.nullable(),
});

export type ProjectSizeResult = z.infer<typeof projectSizeSchema>;

export const measureProgressSchema = z.object({
  measureId: z.string(),
  projectIndex: z.number().int(),
  projectCount: z.number().int(),
  entries: z.number().int(),
});

export type MeasureProgress = z.infer<typeof measureProgressSchema>;

export const MEASURE_PROGRESS_EVENT = "health://progress";

export interface MeasureInput {
  /** Caller-chosen id, used to cancel and to match progress events. */
  measureId: string;
  projects: { path: string; artifacts: string[] }[];
}

/** One result per project, in order. Missing ones weren't reached before it stopped. */
export function measureProjects(input: MeasureInput): Promise<ProjectSizeResult[]> {
  return call("health_measure", z.array(projectSizeSchema), { ...input });
}

/** Resolves to false if it had already finished. */
export function cancelMeasure(measureId: string): Promise<boolean> {
  return call("health_cancel", z.boolean(), { measureId });
}

export function onMeasureProgress(
  handler: (progress: MeasureProgress) => void,
): Promise<UnlistenFn> {
  return listen<unknown>(MEASURE_PROGRESS_EVENT, (event) => {
    const parsed = measureProgressSchema.safeParse(event.payload);
    if (parsed.success) handler(parsed.data);
  });
}
