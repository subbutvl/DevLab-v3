import type { Database } from "sql.js";
import type { SqlClient, SqlValue } from "@/db/client";

/**
 * A SqlClient over an in-memory sql.js database, with the Tauri plugin's semantics
 * ($1 placeholders, multi-statement execute without params, rows as objects).
 * Used by unit tests and the browser mock (`pnpm dev`, Playwright).
 *
 * Foreign keys are enforced because the plugin's driver (sqlx) enforces them too.
 */
export function createSqlJsClient(database: Database): SqlClient {
  database.exec("PRAGMA foreign_keys = ON");

  const run = (sql: string, params: SqlValue[]): { rows: unknown[]; changes: number } => {
    const statement = database.prepare(sql);
    try {
      statement.bind(params);
      const rows: unknown[] = [];
      while (statement.step()) rows.push(statement.getAsObject());
      return { rows, changes: database.getRowsModified() };
    } finally {
      statement.free();
    }
  };

  return {
    execute(sql, params = []) {
      try {
        if (params.length === 0) {
          database.exec(sql);
          return Promise.resolve({ rowsAffected: database.getRowsModified() });
        }
        return Promise.resolve({ rowsAffected: run(sql, params).changes });
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error(String(error)));
      }
    },
    select(sql, params = []) {
      try {
        return Promise.resolve(run(sql, params).rows);
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error(String(error)));
      }
    },
  };
}
