import type { RunOutcome, StoredRun } from "@/core/health/runs";
import type { RunKind } from "@/core/providers/types";

export const KIND_LABELS: Record<RunKind, string> = { build: "Build", test: "Test" };

export const OUTCOME_LABELS: Record<RunOutcome, string> = {
  passed: "Passed",
  failed: "Failed",
  stopped: "Stopped",
  "timed-out": "Took over 20 minutes",
  error: "Couldn't run",
};

/** Semantic colors from DESIGN-SYSTEM.md; nothing for what the user ended. */
export const OUTCOME_TEXT: Record<RunOutcome, string> = {
  passed: "text-emerald-700 dark:text-emerald-400",
  failed: "text-rose-700 dark:text-rose-400",
  stopped: "text-muted-foreground",
  "timed-out": "text-amber-700 dark:text-amber-400",
  error: "text-amber-700 dark:text-amber-400",
};

export function outcomeText(run: Pick<StoredRun, "outcome" | "exitCode">): string {
  const label = OUTCOME_LABELS[run.outcome];
  return run.outcome === "failed" && run.exitCode !== null
    ? `${label} (exit code ${String(run.exitCode)})`
    : label;
}

/** Build first, then test. */
export const RUN_KINDS: readonly RunKind[] = ["build", "test"];
