import { invoke, type InvokeArgs } from "@tauri-apps/api/core";
import type { z } from "zod";
import { toAppError } from "./errors";

/**
 * The single place that calls `invoke()`. Parses the result with `schema` and turns any
 * failure (Rust AppError, IPC error or a schema mismatch) into an AppError.
 */
export async function call<S extends z.ZodType>(
  command: string,
  schema: S,
  args?: InvokeArgs,
): Promise<z.output<S>> {
  try {
    return schema.parse(await invoke<unknown>(command, args));
  } catch (error) {
    throw toAppError(error);
  }
}

/** Rust sends times as milliseconds since the epoch; data uses ISO 8601 strings. */
export function msToIso(ms: number | null): string | null {
  return ms === null ? null : new Date(ms).toISOString();
}
