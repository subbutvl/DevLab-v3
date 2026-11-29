import { z } from "zod";
import type { ScanRoot } from "@/core/types";
import type { SqlClient } from "./client";

export const DEFAULT_MAX_DEPTH = 4;

const scanRootRowSchema = z.object({
  id: z.string(),
  path: z.string(),
  max_depth: z.number(),
  last_scanned_at: z.string().nullable(),
  added_at: z.string(),
  project_count: z.number(),
});

export interface ScanRootWithCount extends ScanRoot {
  projectCount: number;
}

export async function listScanRoots(db: SqlClient): Promise<ScanRootWithCount[]> {
  const rows = z.array(scanRootRowSchema).parse(
    await db.select(`SELECT r.id, r.path, r.max_depth, r.last_scanned_at, r.added_at,
        (SELECT COUNT(*) FROM projects p WHERE p.root_id = r.id) AS project_count
      FROM scan_roots r ORDER BY r.path`),
  );
  return rows.map((row) => ({
    id: row.id,
    path: row.path,
    maxDepth: row.max_depth,
    lastScannedAt: row.last_scanned_at,
    addedAt: row.added_at,
    projectCount: row.project_count,
  }));
}

/**
 * Makes SQLite match Rust's allowlist (ADR-0004): adds metadata for new roots and drops
 * metadata for roots that are no longer allowed. Their projects stay, marked "root removed".
 */
export async function syncScanRoots(
  db: SqlClient,
  allowed: readonly { id: string; path: string }[],
  now: string,
): Promise<void> {
  const known = new Set((await listScanRoots(db)).map((root) => root.id));
  const allowedIds = new Set(allowed.map((root) => root.id));

  for (const root of allowed) {
    if (!known.has(root.id)) {
      await db.execute(
        "INSERT INTO scan_roots (id, path, max_depth, added_at) VALUES ($1, $2, $3, $4)",
        [root.id, root.path, DEFAULT_MAX_DEPTH, now],
      );
    }
  }
  for (const id of known) {
    if (!allowedIds.has(id)) await detachScanRoot(db, id, { removeProjects: false });
  }
}

export async function markScanned(
  db: SqlClient,
  ids: readonly string[],
  at: string,
): Promise<void> {
  for (const id of ids) {
    await db.execute("UPDATE scan_roots SET last_scanned_at = $1 WHERE id = $2", [at, id]);
  }
}

/**
 * Drops a root's metadata. Its projects are either kept (root_id cleared, shown as
 * "root removed") or removed from DevLab. Folders on disk are never touched.
 */
export async function detachScanRoot(
  db: SqlClient,
  id: string,
  options: { removeProjects: boolean },
): Promise<void> {
  if (options.removeProjects) {
    await db.execute(
      "DELETE FROM project_stacks WHERE project_id IN (SELECT id FROM projects WHERE root_id = $1)",
      [id],
    );
    await db.execute(
      "DELETE FROM project_tags WHERE project_id IN (SELECT id FROM projects WHERE root_id = $1)",
      [id],
    );
    await db.execute("DELETE FROM projects WHERE root_id = $1", [id]);
  } else {
    await db.execute("UPDATE projects SET root_id = NULL WHERE root_id = $1", [id]);
  }
  await db.execute("DELETE FROM scan_roots WHERE id = $1", [id]);
}
