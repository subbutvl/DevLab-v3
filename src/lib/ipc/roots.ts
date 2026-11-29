import { z } from "zod";
import { call } from "./call";

/** An entry in the Rust-owned allowlist (roots.json). Depth and scan times live in SQLite. */
export const allowedRootSchema = z.object({
  id: z.string(),
  path: z.string(),
});

export type AllowedRoot = z.infer<typeof allowedRootSchema>;

/** Opens the native folder picker (in Rust). Resolves to null if the user cancels. */
export function addRoot(): Promise<AllowedRoot | null> {
  return call("roots_add", allowedRootSchema.nullable());
}

export function listRoots(): Promise<AllowedRoot[]> {
  return call("roots_list", z.array(allowedRootSchema));
}

export async function removeRoot(id: string): Promise<void> {
  await call("roots_remove", z.null(), { id });
}
