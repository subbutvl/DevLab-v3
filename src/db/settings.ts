import { z } from "zod";
import type { SqlClient } from "./client";

const rowsSchema = z.array(z.object({ value: z.string() }));

/** Keys of the `settings` table. Values are JSON. */
export const settingKeys = {
  activeWorkspace: "ui.activeWorkspaceId",
  /** Status thresholds and background refresh. */
  activity: "activity",
  /** The "git isn't installed" banner is shown only once. */
  gitBannerDismissed: "ui.gitBannerDismissed",
  /** Sort, columns and filters of one dashboard scope ("all" or a workspace id). */
  projectView: (scope: string) => `ui.projectView.${scope}`,
} as const;

/** Reads a setting. Missing, damaged or outdated values return `fallback`. */
export async function getSetting<S extends z.ZodType>(
  db: SqlClient,
  key: string,
  schema: S,
  fallback: z.output<S>,
): Promise<z.output<S>> {
  const [row] = rowsSchema.parse(
    await db.select("SELECT value FROM settings WHERE key = $1", [key]),
  );
  if (!row) return fallback;
  try {
    const parsed = schema.safeParse(JSON.parse(row.value));
    return parsed.success ? parsed.data : fallback;
  } catch {
    return fallback; // not JSON
  }
}

export async function setSetting(db: SqlClient, key: string, value: unknown): Promise<void> {
  await db.execute(
    `INSERT INTO settings (key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    [key, JSON.stringify(value)],
  );
}

export async function deleteSetting(db: SqlClient, key: string): Promise<void> {
  await db.execute("DELETE FROM settings WHERE key = $1", [key]);
}
