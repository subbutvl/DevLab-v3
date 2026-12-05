import { z } from "zod";
import type { StoredCheck } from "@/core/health/dependencies";
import type { DependencyReport } from "@/core/providers/types";
import type { SqlClient } from "./client";
import { queueWrite } from "./writeQueue";

/** The last dependency check of each stack (SPEC-phase-7.md §9). */

const rowSchema = z.object({
  project_id: z.string(),
  root: z.string(),
  stack: z.string(),
  checked_at: z.string(),
  report: z.string(),
});

const severity = z.enum(["low", "moderate", "high", "critical", "unknown"]).catch("unknown");

const reportSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    outdated: z.array(
      z.object({
        name: z.string(),
        current: z.string().nullable(),
        wanted: z.string().nullable(),
        latest: z.string(),
        dev: z.boolean().nullable(),
        major: z.boolean(),
      }),
    ),
    vulnerable: z.array(
      z.object({
        name: z.string(),
        version: z.string().nullable(),
        severity,
        direct: z.boolean().nullable(),
        advisories: z.array(z.object({ title: z.string(), url: z.string().nullable() })),
      }),
    ),
  }),
  z.object({ ok: z.literal(false), message: z.string(), detail: z.string().nullable() }),
]);

function parseReport(text: string): DependencyReport | null {
  try {
    const parsed = reportSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Every stored check. One that can't be read is left out, as if never checked. */
export async function listDependencyChecks(db: SqlClient): Promise<StoredCheck[]> {
  const rows = z
    .array(rowSchema)
    .parse(
      await db.select("SELECT project_id, root, stack, checked_at, report FROM dependency_checks"),
    );
  return rows.flatMap((row) => {
    const report = parseReport(row.report);
    return report === null
      ? []
      : [
          {
            projectId: row.project_id,
            root: row.root,
            stack: row.stack,
            checkedAt: row.checked_at,
            report,
          },
        ];
  });
}

/** Replaces the stack's last check. A project that is gone is skipped. */
export function saveDependencyCheck(db: SqlClient, check: StoredCheck): Promise<void> {
  return queueWrite(async () => {
    await db.execute(
      `INSERT INTO dependency_checks (project_id, root, stack, checked_at, report)
       SELECT $1, $2, $3, $4, $5 WHERE EXISTS (SELECT 1 FROM projects WHERE id = $1)
       ON CONFLICT (project_id, root, stack) DO UPDATE SET
         checked_at = excluded.checked_at, report = excluded.report`,
      [check.projectId, check.root, check.stack, check.checkedAt, JSON.stringify(check.report)],
    );
  });
}
