import Database from "@tauri-apps/plugin-sql";
import type { SqlClient } from "@/db/client";
import { toAppError } from "./errors";

/**
 * Must match `plugins.sql.preload` in src-tauri/tauri.conf.json. The webview is not
 * granted `sql:allow-load`, so this preloaded database is the only one it can use.
 */
export const DATABASE_URL = "sqlite:devlab.db";

export function createTauriSqlClient(): SqlClient {
  const database = Database.get(DATABASE_URL);
  return {
    async execute(sql, params = []) {
      try {
        const result = await database.execute(sql, params);
        return { rowsAffected: result.rowsAffected };
      } catch (error) {
        throw toAppError(error);
      }
    },
    async select(sql, params = []) {
      try {
        return await database.select<unknown[]>(sql, params);
      } catch (error) {
        throw toAppError(error);
      }
    },
  };
}
