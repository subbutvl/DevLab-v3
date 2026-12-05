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

/** Cleaning up build folders (SPEC-phase-7.md §5). */

const folderResultSchema = z.object({
  path: z.string(),
  bytes: bytes.nullable(),
  error: appErrorSchema.nullable(),
});

const projectFoldersSchema = z.object({
  path: z.string(),
  error: appErrorSchema.nullable(),
  folders: z.array(folderResultSchema),
});

export type ProjectFolders = z.infer<typeof projectFoldersSchema>;

export const cleanProgressSchema = z.object({
  cleanId: z.string(),
  done: z.number().int(),
  total: z.number().int(),
});

export type CleanProgress = z.infer<typeof cleanProgressSchema>;

export const CLEAN_PROGRESS_EVENT = "health://clean-progress";

export interface CleanInput {
  /** Caller-chosen id, used to cancel with `cancelMeasure` and to match progress events. */
  cleanId: string;
  projects: { path: string; artifacts: string[] }[];
}

/** Checks the folders again and measures them, for the confirmation. Changes nothing. */
export function checkCleanup(input: CleanInput): Promise<ProjectFolders[]> {
  return call("health_clean_check", z.array(projectFoldersSchema), { ...input });
}

/** Moves the folders to the Recycle Bin or Trash, each checked again first. Ask first. */
export function cleanFolders(input: CleanInput): Promise<ProjectFolders[]> {
  return call("health_clean", z.array(projectFoldersSchema), { ...input });
}

export function onCleanProgress(handler: (progress: CleanProgress) => void): Promise<UnlistenFn> {
  return listen<unknown>(CLEAN_PROGRESS_EVENT, (event) => {
    const parsed = cleanProgressSchema.safeParse(event.payload);
    if (parsed.success) handler(parsed.data);
  });
}
