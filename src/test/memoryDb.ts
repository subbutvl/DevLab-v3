import initSqlJs from "sql.js";
import type { SqlClient } from "@/db/client";
import { runMigrations } from "@/db/migrate";
import { createSqlJsClient } from "@/lib/ipc/sqljs";

/** A fresh, migrated in-memory database for repository tests. */
export async function createTestDb(): Promise<SqlClient> {
  const SQL = await initSqlJs();
  const db = createSqlJsClient(new SQL.Database());
  await runMigrations(db, undefined, () => "2026-01-01T00:00:00.000Z");
  return db;
}
