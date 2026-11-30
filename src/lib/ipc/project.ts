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
