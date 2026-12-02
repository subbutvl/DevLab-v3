import { z } from "zod";
import type { ProjectSize } from "@/core/health/sizes";
import type { SqlClient } from "./client";
import { queueWrite } from "./writeQueue";

const rowSchema = z.object({
  project_id: z.string(),
  total_bytes: z.number(),
  files: z.number(),
  artifacts: z.string(),
  unreadable: z.number(),
  links: z.number(),
  truncated: z.number(),
  measured_at: z.string(),
});

const artifactsSchema = z.array(z.object({ path: z.string(), bytes: z.number().nonnegative() }));

function parseArtifacts(text: string): ProjectSize["artifacts"] {
  try {
    const parsed = artifactsSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

/** The last measured size of every project that has one. */
export async function listProjectSizes(db: SqlClient): Promise<ProjectSize[]> {
  const rows = z.array(rowSchema).parse(
    await db.select(
      `SELECT project_id, total_bytes, files, artifacts, unreadable, links, truncated, measured_at
         FROM project_sizes`,
    ),
  );
  return rows.map((row) => ({
    projectId: row.project_id,
    totalBytes: row.total_bytes,
    files: row.files,
    artifacts: parseArtifacts(row.artifacts),
    unreadable: row.unreadable,
    links: row.links,
    truncated: row.truncated !== 0,
    measuredAt: row.measured_at,
  }));
}

/** Replaces the stored sizes of these projects. A project that is gone is skipped. */
export function saveProjectSizes(db: SqlClient, sizes: readonly ProjectSize[]): Promise<void> {
  return queueWrite(async () => {
    for (const size of sizes) {
      await db.execute(
        `INSERT INTO project_sizes
           (project_id, total_bytes, files, artifacts, unreadable, links, truncated, measured_at)
         SELECT $1, $2, $3, $4, $5, $6, $7, $8 WHERE EXISTS (SELECT 1 FROM projects WHERE id = $1)
         ON CONFLICT (project_id) DO UPDATE SET
           total_bytes = excluded.total_bytes, files = excluded.files,
           artifacts = excluded.artifacts, unreadable = excluded.unreadable,
           links = excluded.links, truncated = excluded.truncated,
           measured_at = excluded.measured_at`,
        [
          size.projectId,
          size.totalBytes,
          size.files,
          JSON.stringify(size.artifacts),
          size.unreadable,
          size.links,
          size.truncated ? 1 : 0,
          size.measuredAt,
        ],
      );
    }
  });
}
