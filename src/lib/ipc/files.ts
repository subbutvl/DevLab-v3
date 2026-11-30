import { z } from "zod";
import type { FileKind, FolderListing } from "@/core/files/tree";
import { call, msToIso } from "./call";

/** A project's files. `project` is absolute; other paths are relative to it, with `/`. */

const entrySchema = z.object({
  name: z.string(),
  kind: z.enum(["folder", "file", "link"]) satisfies z.ZodType<FileKind>,
  ignored: z.boolean(),
});

const listingSchema = z.object({
  entries: z.array(entrySchema),
  total: z.number(),
}) satisfies z.ZodType<FolderListing>;

/** Why a text file can't be edited. */
const lockSchema = z.enum(["type", "mixedLineEndings", "readOnly"]);
export type LockReason = z.infer<typeof lockSchema>;

const contentSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("folder") }),
  z.object({
    kind: z.literal("text"),
    // Editors only use \n. Rust keeps the file's own line breaks when it saves.
    text: z.string().transform((text) => text.replace(/\r\n?/g, "\n")),
    /** Changes with the file. Needed to save it. */
    version: z.string(),
    locked: lockSchema.nullable(),
  }),
  z.object({
    kind: z.literal("image"),
    mime: z.string().regex(/^image\/[a-z+-]+$/),
    data: z.string(),
  }),
  z.object({ kind: z.literal("binary") }),
  z.object({ kind: z.literal("tooLarge") }),
]);

export type FileContent = z.output<typeof contentSchema>;

export const openedFileSchema = z
  .object({
    content: contentSchema,
    sizeBytes: z.number(),
    modifiedMs: z.number().nullable(),
  })
  .transform(({ modifiedMs, ...rest }) => ({ ...rest, modifiedAt: msToIso(modifiedMs) }));

export type OpenedFile = z.output<typeof openedFileSchema>;

/** What is in a folder; "" is the project itself. At most 2,000 entries, never `.git`. */
export function listFolder(project: string, folder: string): Promise<FolderListing> {
  return call("files_list", listingSchema, { project, folder });
}

/** Text up to 1 MB, images up to 10 MB. Links are never followed. */
export function openFile(project: string, file: string): Promise<OpenedFile> {
  return call("files_open", openedFileSchema, { project, file });
}

/** Shows a file or folder in Explorer or Finder. */
export async function revealFile(project: string, file: string): Promise<void> {
  await call("files_reveal", z.null(), { project, file });
}

export const savedSchema = z
  .object({ version: z.string(), sizeBytes: z.number(), modifiedMs: z.number().nullable() })
  .transform(({ modifiedMs, ...rest }) => ({ ...rest, modifiedAt: msToIso(modifiedMs) }));

/**
 * Saves a text file. Fails with CONFLICT if it isn't at `expected` any more. Null replaces
 * or creates it whatever is there: ask the user first.
 */
export function saveFile(project: string, file: string, text: string, expected: string | null) {
  return call("files_save", savedSchema, { project, file, text, expected });
}

/** Returns the new path. Fails with CONFLICT if the name is taken. */
export function createEntry(
  project: string,
  folder: string,
  name: string,
  kind: "file" | "folder",
): Promise<string> {
  return call("files_create", z.string(), { project, folder, name, kind });
}

/** Renames in the same folder. Returns the new path. Fails with CONFLICT if it's taken. */
export function renameEntry(project: string, path: string, name: string): Promise<string> {
  return call("files_rename", z.string(), { project, path, name });
}

const contentsSchema = z.object({
  files: z.number(),
  folders: z.number(),
  /** There is more than was counted. */
  more: z.boolean(),
  /** It contains a git repository of its own. */
  repository: z.boolean(),
});

export type FolderContents = z.infer<typeof contentsSchema>;

/** What would be deleted. */
export function getContents(project: string, path: string): Promise<FolderContents> {
  return call("files_contents", contentsSchema, { project, path });
}

/** Moves to the Recycle Bin or Trash, or fails. Never deletes for good. */
export async function trashEntry(project: string, path: string): Promise<void> {
  await call("files_trash", z.null(), { project, path });
}

/** The file with unsaved changes, so that closing the window asks first. */
export async function setUnsavedFile(file: string | null): Promise<void> {
  await call("files_set_unsaved", z.null(), { file });
}
