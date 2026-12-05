import { z } from "zod";
import type { ToolOutput } from "@/core/providers/types";
import { call } from "./call";

/** Dependency checks (ADR-0014, SPEC-phase-7.md §9). `health_cancel` stops one. */

const outputSchema = z.object({
  exitCode: z.number().int().nullable(),
  stdout: z.string(),
  stderr: z.string(),
});

const checkedSchema = z.object({ outdated: outputSchema, vulnerable: outputSchema });

export interface DepsChecked {
  outdated: ToolOutput;
  vulnerable: ToolOutput;
}

export interface DepsCheckRequest {
  /** The project's absolute path. */
  path: string;
  /** The stack's folder, relative to the project. */
  root: string;
  /** The provider's tool id; Rust has its commands. */
  tool: string;
}

/** Runs the tool's two commands, only after the user confirmed. */
export function checkDependencies(
  checkId: string,
  request: DepsCheckRequest,
): Promise<DepsChecked> {
  return call("deps_check", checkedSchema, { checkId, ...request });
}
