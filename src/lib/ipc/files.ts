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

const contentSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("folder") }),
  z.object({ kind: z.literal("text"), text: z.string() }),
  z.object({
    kind: z.literal("image"),
    mime: z.string().regex(/^image\/[a-z+-]+$/),
    data: z.string(),
  }),
  z.object({ kind: z.literal("binary") }),
  z.object({ kind: z.literal("tooLarge") }),
]);

const openedFileSchema = z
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
