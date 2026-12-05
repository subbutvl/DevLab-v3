import { providerFor } from "../providers/registry";
import type { RunKind, StackProvider } from "../providers/types";
import type { Project, StackInfo } from "../types";
import { matchesQuery } from "./sizes";

/** Build and test records (SPEC-phase-7.md §10, ADR-0015). */

export const RUN_OUTCOMES = ["passed", "failed", "stopped", "timed-out", "error"] as const;
export type RunOutcome = (typeof RUN_OUTCOMES)[number];

/** Lines of output that are kept with a run. */
export const KEPT_LINES = 200;

export interface StoredRun {
  projectId: string;
  root: string;
  stack: string;
  kind: RunKind;
  commandLine: string;
  startedAt: string;
  /** Null if it couldn't start. */
  durationMs: number | null;
  outcome: RunOutcome;
  exitCode: number | null;
  /** The last lines, at most KEPT_LINES. */
  output: string[];
}

export type RunsProject = Pick<
  Project,
  "id" | "name" | "path" | "stacks" | "missing" | "archive" | "hasGit"
>;

export interface RunRow<P extends RunsProject> {
  project: P;
  /** The first stack that can run something, or null with `unsupported` saying why. */
  stack: StackInfo | null;
  tool: string | null;
  kinds: RunKind[];
  unsupported: string | null;
  trusted: boolean;
  build: StoredRun | null;
  test: StoredRun | null;
}

/**
 * Paths compare without their separators, and without their case where the file system
 * ignores it (Windows and macOS), because Rust returns canonical paths.
 */
export function samePath(a: string, b: string, ignoreCase: boolean): boolean {
  const norm = (path: string) => {
    const plain = path.replaceAll("\\", "/").replace(/\/+$/, "");
    return ignoreCase ? plain.toLowerCase() : plain;
  };
  return norm(a) === norm(b);
}

/** One row for each project that isn't missing or archived and has a stack. */
export function runRows<P extends RunsProject>(
  projects: readonly P[],
  runs: readonly StoredRun[],
  trustedPaths: readonly string[],
  ignoreCase: boolean,
  providers?: readonly StackProvider[],
): RunRow<P>[] {
  return projects
    .filter((project) => !project.missing && project.archive === null && project.stacks.length > 0)
    .map((project) => {
      const reasons: string[] = [];
      let found: { stack: StackInfo; tool: string; kinds: RunKind[] } | null = null;
      for (const stack of project.stacks) {
        const support = providerFor(stack.stack, providers)?.runCommands(stack) ?? {
          unsupported: "Unknown stack.",
        };
        if ("unsupported" in support) reasons.push(support.unsupported);
        else {
          found = { stack, tool: support.tool, kinds: support.kinds };
          break;
        }
      }
      const last = (kind: RunKind) =>
        found === null
          ? null
          : (runs.find(
              (run) =>
                run.projectId === project.id &&
                run.root === found.stack.root &&
                run.stack === found.stack.stack &&
                run.kind === kind,
            ) ?? null);
      return {
        project,
        stack: found?.stack ?? null,
        tool: found?.tool ?? null,
        kinds: found?.kinds ?? [],
        unsupported: found ? null : [...new Set(reasons)].join(" "),
        trusted:
          project.hasGit && trustedPaths.some((path) => samePath(path, project.path, ignoreCase)),
        build: last("build"),
        test: last("test"),
      };
    });
}

export function viewRunRows<P extends RunsProject>(
  rows: readonly RunRow<P>[],
  query: string,
): RunRow<P>[] {
  return rows
    .filter((row) => matchesQuery(query, row.project.name, row.project.path))
    .sort(
      (a, b) =>
        a.project.name.localeCompare(b.project.name) ||
        a.project.path.localeCompare(b.project.path),
    );
}

/** Keeps the last lines, so a long build doesn't fill the database. */
export function lastLines(lines: readonly string[], keep = KEPT_LINES): string[] {
  return lines.slice(Math.max(0, lines.length - keep));
}
