import { z } from "zod";
import type { RawItem } from "@/core/library/item";
import { call } from "./call";
import { appErrorSchema } from "./errors";
import { openedFileSchema, savedSchema, type OpenedFile } from "./files";
import { diffSchema } from "./gitChanges";
import { pageSchema } from "./gitHistory";

/** The AI context library. Rust knows its folder, so paths are below `items/` (ADR-0009). */

/** The library as the `project` of git commands, `openFile` and the launchers. */
export const LIBRARY_PROJECT = "library";

const stateSchema = z
  .object({
    path: z.string(),
    name: z.string(),
    description: z.string(),
    /** Why it can't be used now, or null. */
    problem: appErrorSchema.nullable(),
  })
  .nullable();

export type LibraryState = NonNullable<z.infer<typeof stateSchema>>;

/** Null if no library was chosen yet. */
export function getLibraryState(): Promise<LibraryState | null> {
  return call("library_state", stateSchema);
}

/** Creates one in an empty folder from a native dialog. False if it was cancelled. */
export function createLibrary(): Promise<boolean> {
  return call("library_create", z.boolean());
}

/** Uses an existing one from a native dialog. False if it was cancelled. */
export function chooseLibrary(): Promise<boolean> {
  return call("library_choose", z.boolean());
}

/** Only forgets where it is. */
export async function forgetLibrary(): Promise<void> {
  await call("library_forget", z.null());
}

/** Shows its folder in Explorer or Finder. */
export async function revealLibrary(): Promise<void> {
  await call("library_reveal", z.null());
}

const itemsSchema = z.object({
  items: z.array(
    z.object({
      type: z.string(),
      slug: z.string(),
      json: z.string().nullable(),
      version: z.string().nullable(),
      files: z.array(z.object({ path: z.string(), sizeBytes: z.number() })),
    }) satisfies z.ZodType<RawItem>,
  ),
  incomplete: z.boolean(),
});

/** At most 2,000. */
export function listItems(): Promise<z.infer<typeof itemsSchema>> {
  return call("library_items", itemsSchema);
}

export function openLibraryFile(path: string): Promise<OpenedFile> {
  return call("library_open", openedFileSchema, { path });
}

/** Fails with CONFLICT if the file isn't at `expected` any more. Check for secrets first. */
export function saveLibraryFile(path: string, text: string, expected: string) {
  return call("library_save", savedSchema, { path, text, expected });
}

export interface NewItem {
  type: string;
  slug: string;
  /** The content of `item.json`. */
  json: string;
  fileName: string;
  text: string;
}

/** Adds all of it or nothing. CONFLICT if the name is taken. Check for secrets first. */
export async function addItem(item: NewItem): Promise<void> {
  await call("library_add", z.null(), { item });
}

/** Moves the item to the Recycle Bin or Trash, or fails. */
export async function trashItem(type: string, slug: string): Promise<void> {
  await call("library_trash", z.null(), { type, slug });
}

/** The newest 100 commits that changed a file. */
export function getFileHistory(path: string) {
  return call("library_history", pageSchema, { path });
}

export function getFileDiff(hash: string, path: string) {
  return call("library_diff", diffSchema, { hash, path });
}

const remoteSchema = z.object({
  /** Without credentials. */
  url: z.string().nullable(),
  /** Why DevLab doesn't set it, or null. */
  problem: z.string().nullable(),
});

export function getLibraryRemote(): Promise<z.infer<typeof remoteSchema>> {
  return call("library_remote", remoteSchema);
}

/**
 * Asks in a native dialog, and needs a trusted repository. False if it was cancelled.
 * Nothing is sent.
 */
export function setLibraryRemote(url: string): Promise<boolean> {
  return call("library_set_remote", z.boolean(), { url });
}
