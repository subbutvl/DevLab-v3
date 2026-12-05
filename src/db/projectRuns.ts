import { z } from "zod";
import { RUN_OUTCOMES, type StoredRun } from "@/core/health/runs";
import type { SqlClient } from "./client";
import { queueWrite } from "./writeQueue";

/** The last build and the last test of each stack (SPEC-phase-7.md §10). */

const rowSchema = z.object({
  project_id: z.string(),
  root: z.string(),
  stack: z.string(),
  kind: z.enum(["build", "test"]),
  command_line: z.string(),
  started_at: z.string(),
  duration_ms: z.number().nullable(),
  outcome: z.enum(RUN_OUTCOMES),
  exit_code: z.number().nullable(),
  output: z.string(),
});

function parseOutput(text: string): string[] {
  try {
    const parsed = z.array(z.string()).safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

/** Every stored run. A row that can't be read is left out, as if it never ran. */
export async function listProjectRuns(db: SqlClient): Promise<StoredRun[]> {
  const rows: unknown[] = await db.select(
    `SELECT project_id, root, stack, kind, command_line, started_at, duration_ms, outcome,
            exit_code, output
       FROM project_runs`,
  );
  return rows.flatMap((raw) => {
    const row = rowSchema.safeParse(raw);
    if (!row.success) return [];
    const r = row.data;
    return [
      {
        projectId: r.project_id,
        root: r.root,
        stack: r.stack,
        kind: r.kind,
        commandLine: r.command_line,
        startedAt: r.started_at,
        durationMs: r.duration_ms,
        outcome: r.outcome,
        exitCode: r.exit_code,
        output: parseOutput(r.output),
      },
    ];
  });
}

/** Replaces the stack's last run of this kind. A project that is gone is skipped. */
export function saveProjectRun(db: SqlClient, run: StoredRun): Promise<void> {
  return queueWrite(async () => {
    await db.execute(
      `INSERT INTO project_runs (project_id, root, stack, kind, command_line, started_at,
         duration_ms, outcome, exit_code, output)
       SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, $10
        WHERE EXISTS (SELECT 1 FROM projects WHERE id = $1)
       ON CONFLICT (project_id, root, stack, kind) DO UPDATE SET
         command_line = excluded.command_line, started_at = excluded.started_at,
         duration_ms = excluded.duration_ms, outcome = excluded.outcome,
         exit_code = excluded.exit_code, output = excluded.output`,
      [
        run.projectId,
        run.root,
        run.stack,
        run.kind,
        run.commandLine,
        run.startedAt,
        run.durationMs,
        run.outcome,
        run.exitCode,
        JSON.stringify(run.output),
      ],
    );
  });
}
