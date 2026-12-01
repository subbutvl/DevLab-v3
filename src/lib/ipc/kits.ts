import { z } from "zod";
import type { FileWrite } from "@/core/kits/plan";
import { call } from "./call";
import { appErrorSchema } from "./errors";
import { savedSchema } from "./files";

/** Kits in the library, and applying them to projects (ADR-0010). */

const kitsSchema = z.object({
  kits: z.array(
    z.object({
      slug: z.string(),
      json: z.string().nullable(),
      version: z.string().nullable(),
    }),
  ),
  /** There are more than 500. */
  incomplete: z.boolean(),
});

export function listKits(): Promise<z.infer<typeof kitsSchema>> {
  return call("kits_list", kitsSchema);
}

/** Null as `expected` creates a kit. Fails with CONFLICT if it changed or exists. */
export async function saveKit(slug: string, json: string, expected: string | null): Promise<void> {
  await call("kits_save", savedSchema, { slug, json, expected });
}

/** Moves it to the Recycle Bin or Trash. Ask first. */
export async function trashKit(slug: string): Promise<void> {
  await call("kits_trash", z.null(), { slug });
}

/** The last commit of each library file (below `items/`), or null if it was changed. */
export function getSources(paths: string[]): Promise<(string | null)[]> {
  return call("kits_sources", z.array(z.string().nullable()), { paths });
}

const appliedSchema = z.object({
  written: z.array(z.string()),
  /** The files after this one weren't tried. */
  failed: z.object({ path: z.string(), error: appErrorSchema }).nullable(),
});

export type AppliedFiles = z.infer<typeof appliedSchema>;

/**
 * Writes files into a project. If one isn't as `expected`, nothing is written. Only after
 * the user confirmed the list.
 */
export function applyFiles(project: string, files: FileWrite[]): Promise<AppliedFiles> {
  return call("kits_apply", appliedSchema, { project, files });
}

/** Null as `expected` means that there is no manifest yet. */
export async function saveManifest(
  project: string,
  text: string,
  expected: string | null,
): Promise<void> {
  await call("kits_save_manifest", savedSchema, { project, text, expected });
}
