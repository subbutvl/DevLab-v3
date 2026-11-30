import { z } from "zod";
import { call } from "./call";

/** Where DevLab keeps its own data. */
export function getDataFolder(): Promise<string> {
  return call("data_folder", z.string());
}

export async function revealDataFolder(): Promise<void> {
  await call("data_folder_reveal", z.null());
}

/** Forgets every scan root and custom program. The database is cleared separately. */
export async function resetRustData(): Promise<void> {
  await call("data_reset", z.null());
}
