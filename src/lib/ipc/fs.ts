import { z } from "zod";
import { mapLimit } from "@/core/utils/mapLimit";
import { call, msToIso } from "./call";

export const textFileSchema = z.object({
  path: z.string(),
  content: z.string(),
  truncated: z.boolean(),
  sizeBytes: z.number(),
});

export type TextFile = z.infer<typeof textFileSchema>;

export const pathStatSchema = z
  .object({
    path: z.string(),
    exists: z.boolean(),
    isDir: z.boolean(),
    isFile: z.boolean(),
    sizeBytes: z.number().nullable(),
    modifiedMs: z.number().nullable(),
  })
  .transform(({ modifiedMs, ...rest }) => ({ ...rest, modifiedAt: msToIso(modifiedMs) }));

export type PathStat = z.output<typeof pathStatSchema>;

/**
 * Reads a UTF-8 text file inside an allowed root. Rust caps `maxBytes` at 1 MiB and
 * rejects paths outside the roots with NOT_ALLOWED.
 */
export function readTextFile(path: string, maxBytes: number): Promise<TextFile> {
  return call("fs_read_text", textFileSchema, { path, maxBytes });
}

/** Existence, type, size and modified time for each path, in input order. */
export function statPaths(paths: string[]): Promise<PathStat[]> {
  return call("fs_stat", z.array(pathStatSchema), { paths });
}

/**
 * Whether each path exists. One that can't be checked counts as existing, so a project is
 * never called missing by mistake. Checked one by one: `fs_stat` fails as a whole if any
 * path isn't allowed.
 */
export function pathsExist(paths: string[]): Promise<boolean[]> {
  return mapLimit(paths, 8, async (path) => {
    try {
      const [stat] = await statPaths([path]);
      return stat?.exists ?? true;
    } catch {
      return true;
    }
  });
}
