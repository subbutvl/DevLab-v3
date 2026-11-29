/** A SQL value as the sqlite plugin binds it. Booleans are stored as 0/1. */
export type SqlValue = string | number | null;

/**
 * What repositories need from a database. Implemented by the Tauri SQL plugin
 * (src/lib/ipc/sql.ts) and by sql.js for tests and the browser mock.
 *
 * Statements use `$1, $2…` placeholders. `execute` with no params may contain several
 * statements (used by migrations).
 */
export interface SqlClient {
  execute(sql: string, params?: SqlValue[]): Promise<{ rowsAffected: number }>;
  select(sql: string, params?: SqlValue[]): Promise<unknown[]>;
}
