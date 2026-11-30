import { z } from "zod";
import { call, msToIso } from "./call";

const inspectionSchema = z
  .object({
    markersFound: z.array(z.string()),
    hasGit: z.boolean(),
    dirMtimeMs: z.number().nullable(),
  })
  .transform(({ dirMtimeMs, ...rest }) => ({ ...rest, dirModifiedAt: msToIso(dirMtimeMs) }));

/** What a scan reports for a project, for one known folder. */
export function inspectProject(path: string, filters: { markers: string[]; skipDirs: string[] }) {
  return call("project_inspect", inspectionSchema, { path, ...filters });
}

const locationSchema = z.object({ rootId: z.string(), path: z.string() });

/** A folder inside a scan root. */
export type ProjectLocation = z.infer<typeof locationSchema>;

/**
 * Opens the native folder picker (in Rust). Resolves to null if the user cancels, and
 * fails with NOT_ALLOWED if the folder isn't inside a scan root.
 */
export function locateProject(): Promise<ProjectLocation | null> {
  return call("project_locate", locationSchema.nullable());
}

/** Newest time among up to `limit` (at most 5,000) files, or null if there are none. */
export async function getNewestFileTime(
  path: string,
  skipDirs: string[],
  limit: number,
): Promise<string | null> {
  return msToIso(
    await call("activity_newest_mtime", z.number().nullable(), { path, skipDirs, limit }),
  );
}
