import initSqlJs from "sql.js";
import wasmUrl from "sql.js/dist/sql-wasm.wasm?url";
import { z } from "zod";
import type { SqlClient } from "@/db/client";
import { createSqlJsClient } from "./sqljs";

const argsSchema = z.object({
  query: z.string(),
  values: z.array(z.union([z.string(), z.number(), z.null()])).default([]),
});

let client: Promise<SqlClient> | undefined;

function database(): Promise<SqlClient> {
  // Vitest runs in Node, where sql.js finds its wasm next to itself.
  const options = import.meta.env.MODE === "test" ? undefined : { locateFile: () => wasmUrl };
  client ??= initSqlJs(options).then((SQL) => createSqlJsClient(new SQL.Database()));
  return client;
}

/** Handles the sql plugin's IPC in the browser mock with an in-memory sql.js database. */
export async function handleMockSql(cmd: string, payload: unknown): Promise<unknown> {
  const { query, values } = argsSchema.parse(payload);
  const db = await database();
  if (cmd === "plugin:sql|select") return db.select(query, values);
  const { rowsAffected } = await db.execute(query, values);
  return [rowsAffected, 0]; // [rowsAffected, lastInsertId], like the plugin
}
