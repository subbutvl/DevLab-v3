import type { SqlClient } from "./client";
import { queueWrite } from "./writeQueue";

/** Child tables first, because foreign keys are enforced. */
const TABLES = [
  "project_stacks",
  "project_tags",
  "project_sizes",
  "dependency_checks",
  "project_runs",
  "projects",
  "scan_roots",
  "workspaces",
  "settings",
  "stack_presets",
] as const;

/**
 * "Reset all data": empties every table except `schema_migrations`, in one statement list
 * so it happens completely or not at all. Then `resetRust` forgets the scan roots and
 * custom programs. Both are one queued step, so no other write can come in between.
 */
export function resetAllData(db: SqlClient, resetRust: () => Promise<void>): Promise<void> {
  return queueWrite(async () => {
    const deletes = TABLES.map((table) => `DELETE FROM ${table};`).join("\n");
    try {
      await db.execute(`BEGIN;\n${deletes}\nCOMMIT;`);
    } catch (error) {
      // Best effort: the failing statement left the transaction open.
      await db.execute("ROLLBACK").catch(() => undefined);
      throw error;
    }
    await resetRust();
  });
}
