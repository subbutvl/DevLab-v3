import { z } from "zod";
import type { FoundInProject } from "@/core/context/find";
import type { ContextPattern } from "@/core/context/patterns";
import { call, msToIso } from "./call";

const foundSchema = z.object({
  files: z.array(
    z
      .object({
        path: z.string(),
        pattern: z.number().int(),
        sizeBytes: z.number(),
        modifiedMs: z.number().nullable(),
      })
      .transform(({ modifiedMs, ...rest }) => ({ ...rest, modifiedAt: msToIso(modifiedMs) })),
  ),
  incomplete: z.boolean(),
});

/**
 * The AI context files of one project: names, sizes and dates, but no contents. At most 500
 * files. Never follows links. `project` is absolute.
 */
export function findInProject(
  project: string,
  patterns: readonly ContextPattern[],
  skipDirs: readonly string[],
): Promise<FoundInProject> {
  return call("context_find", foundSchema, {
    project,
    patterns: patterns.map(({ glob, maxDepth }) => ({ glob, maxDepth })),
    skipDirs,
  });
}
