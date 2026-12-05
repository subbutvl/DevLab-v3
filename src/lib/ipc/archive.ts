import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { z } from "zod";
import { call } from "./call";

/** Archiving projects (ADR-0016, SPEC-phase-7.md §8). `health_cancel` stops zipping. */

export type ArchiveKind = "move" | "zip";

export interface ArchiveRequest {
  /** The project's absolute path. */
  path: string;
  kind: ArchiveKind;
  /** Build folders, relative to the project. */
  artifacts: string[];
  includeBuildFolders: boolean;
}

const bytes = z.number().int().nonnegative();

const planSchema = z.object({
  kind: z.enum(["move", "zip"]),
  destination: z.string(),
  files: bytes,
  bytes,
  leftOut: z.array(z.string()),
});

export type ArchivePlan = z.infer<typeof planSchema>;

const archivedSchema = z.object({ path: z.string(), rootId: z.string().nullable() });

export type Archived = z.infer<typeof archivedSchema>;

const progressSchema = z.object({
  archiveId: z.string(),
  step: z.enum(["zipping", "checking", "trashing"]),
  doneBytes: bytes,
  totalBytes: bytes,
});

export type ArchiveProgress = z.infer<typeof progressSchema>;

export const ARCHIVE_PROGRESS_EVENT = "archive://progress";

/** The archive folder, or null if none is chosen or it's no longer allowed. */
export function getArchiveFolder(): Promise<string | null> {
  return call("archive_folder_get", z.string().nullable());
}

/** Opens the native folder picker in Rust. Null if the user cancels. */
export function chooseArchiveFolder(): Promise<string | null> {
  return call("archive_folder_choose", z.string().nullable());
}

/** What archiving would do. Changes nothing. */
export function checkArchive(request: ArchiveRequest): Promise<ArchivePlan> {
  return call("archive_check", planSchema, { request });
}

/** Moves or zips the project, after the user confirmed `destination`. */
export function runArchive(
  archiveId: string,
  request: ArchiveRequest,
  destination: string,
): Promise<Archived> {
  return call("archive_run", archivedSchema, { archiveId, request, destination });
}

export function onArchiveProgress(
  handler: (progress: ArchiveProgress) => void,
): Promise<UnlistenFn> {
  return listen<unknown>(ARCHIVE_PROGRESS_EVENT, (event) => {
    const parsed = progressSchema.safeParse(event.payload);
    if (parsed.success) handler(parsed.data);
  });
}
