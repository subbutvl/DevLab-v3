import { z } from "zod";
import { call } from "./call";

/** The tools that create projects. Rust has the list and their names (ADR-0011). */

const toolSchema = z.object({
  id: z.string(),
  label: z.string(),
  purpose: z.string(),
  /** "notFound" doesn't mean that it isn't installed. "problem" has no version. */
  status: z.enum(["found", "notFound", "problem"]),
  /** Null if it isn't known. */
  path: z.string().nullable(),
  version: z.string().nullable(),
  problem: z.string().nullable(),
});

export type ProjectTool = z.infer<typeof toolSchema>;

/** Only looks for them, and reads their versions. Nothing is downloaded or changed. */
export function listTools(): Promise<ProjectTool[]> {
  return call("tools_list", z.array(toolSchema));
}
