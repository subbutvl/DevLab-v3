import { createTauriSqlClient } from "@/lib/ipc/sql";
import type { SqlClient } from "./client";
import { runMigrations } from "./migrate";

let ready: Promise<SqlClient> | undefined;

/** The app database, migrated on first use. */
export function getDb(): Promise<SqlClient> {
  ready ??= (async () => {
    const client = createTauriSqlClient();
    await runMigrations(client);
    return client;
  })().catch((error: unknown) => {
    ready = undefined; // let the next call retry
    throw error;
  });
  return ready;
}
