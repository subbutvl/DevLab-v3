import { z } from "zod";
import type { SqlClient } from "./client";
import { MIGRATIONS, type Migration } from "./migrations";

const appliedSchema = z.array(z.object({ version: z.number() }));

/**
 * Applies pending migrations. Each one runs as a single multi-statement `execute` wrapped
 * in a transaction, so it lands completely or not at all. (Separate `execute` calls may
 * use different pooled connections, so a transaction can't span them.)
 */
export async function runMigrations(
  db: SqlClient,
  migrations: readonly Migration[] = MIGRATIONS,
  now: () => string = () => new Date().toISOString(),
): Promise<number[]> {
  await db.execute(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version     INTEGER PRIMARY KEY,
    name        TEXT NOT NULL,
    applied_at  TEXT NOT NULL
  )`);

  const applied = new Set(
    appliedSchema
      .parse(await db.select("SELECT version FROM schema_migrations"))
      .map((row) => row.version),
  );
  const pending = [...migrations]
    .sort((a, b) => a.version - b.version)
    .filter((migration) => !applied.has(migration.version));

  for (const migration of pending) {
    if (!/^[a-z0-9_-]+$/i.test(migration.name)) {
      throw new Error(`Invalid migration name: ${migration.name}`);
    }
    // Values are inlined because a multi-statement execute takes no parameters; both are
    // controlled here (an integer, a validated name, an ISO timestamp).
    const script = `BEGIN;
${migration.sql}
INSERT INTO schema_migrations (version, name, applied_at)
  VALUES (${String(migration.version)}, '${migration.name}', '${now()}');
COMMIT;`;
    try {
      await db.execute(script);
    } catch (error) {
      // Best effort: the failing statement left the transaction open.
      await db.execute("ROLLBACK").catch(() => undefined);
      throw error;
    }
  }
  return pending.map((migration) => migration.version);
}
