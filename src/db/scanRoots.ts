import { z } from "zod";
import type { ScanRoot } from "@/core/types";
import type { SqlClient } from "./client";
import { queueWrite } from "./writeQueue";

export const DEFAULT_MAX_DEPTH = 4;
/** The same limit as in Rust. */
export const MAX_DEPTH_LIMIT = 8;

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
 *
 * `readAllowed` runs inside the write queue, so each sync uses a newer allowlist than the
 * one before it. A list read earlier could undo a folder added in the meantime.
 */
export function syncScanRoots(
  db: SqlClient,
  readAllowed: () => Promise<readonly { id: string; path: string }[]>,
  now: string,
): Promise<void> {
  return queueWrite(async () => {
    await syncScanRootsNow(db, await readAllowed(), now);
  });
}

async function syncScanRootsNow(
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
    if (!allowedIds.has(id)) await detachScanRootNow(db, id, { removeProjects: false });
  }
}

/** How deep to look for projects in a root, from 1 to 8 folders. Used by the next scan. */
export async function setScanRootDepth(db: SqlClient, id: string, maxDepth: number): Promise<void> {
  if (!Number.isInteger(maxDepth) || maxDepth < 1 || maxDepth > MAX_DEPTH_LIMIT) {
    throw new Error(`Choose a depth from 1 to ${String(MAX_DEPTH_LIMIT)}.`);
  }
  await db.execute("UPDATE scan_roots SET max_depth = $1 WHERE id = $2", [maxDepth, id]);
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
 *
 * `revoke` takes the root off Rust's allowlist first. It runs in the same queued step:
 * otherwise a sync in between would keep the projects whatever `removeProjects` says.
 */
export function detachScanRoot(
  db: SqlClient,
  id: string,
  options: { removeProjects: boolean; revoke?: () => Promise<void> },
): Promise<void> {
  return queueWrite(async () => {
    await options.revoke?.();
    await detachScanRootNow(db, id, options);
  });
}

async function detachScanRootNow(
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
    await db.execute(
      "DELETE FROM project_sizes WHERE project_id IN (SELECT id FROM projects WHERE root_id = $1)",
      [id],
    );
    await db.execute(
      "DELETE FROM dependency_checks WHERE project_id IN (SELECT id FROM projects WHERE root_id = $1)",
      [id],
    );
    await db.execute(
      "DELETE FROM project_runs WHERE project_id IN (SELECT id FROM projects WHERE root_id = $1)",
      [id],
    );
    await db.execute("DELETE FROM projects WHERE root_id = $1", [id]);
  } else {
    await db.execute("UPDATE projects SET root_id = NULL WHERE root_id = $1", [id]);
  }
  await db.execute("DELETE FROM scan_roots WHERE id = $1", [id]);
}
