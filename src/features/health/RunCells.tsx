import { Button } from "@/components/ui/button";
import type { RunRow, StoredRun } from "@/core/health/runs";
import type { RunKind } from "@/core/providers/types";
import type { Project } from "@/core/types";
import { formatRelativeTime } from "@/lib/utils/format";
import { KIND_LABELS, OUTCOME_TEXT, outcomeText, RUN_KINDS } from "./runLabels";

export interface RunCellsProps {
  busy: boolean;
  onRun: (row: RunRow<Project>, kind: RunKind) => void;
  onTrust: (row: RunRow<Project>) => void;
  onOutput: (row: RunRow<Project>, run: StoredRun) => void;
}

/** The last run of one kind, with its output. */
export function LastRun({
  row,
  kind,
  onOutput,
}: { row: RunRow<Project>; kind: RunKind } & { onOutput: RunCellsProps["onOutput"] }) {
  if (row.stack === null) return <span className="text-muted-foreground">–</span>;
  if (!row.kinds.includes(kind)) {
    return <span className="text-muted-foreground">No {kind} script</span>;
  }
  const run = row[kind];
  if (run === null) return <span className="text-muted-foreground">Never run</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2">
      <span className={OUTCOME_TEXT[run.outcome]}>{outcomeText(run)}</span>
      <span className="text-muted-foreground">{formatRelativeTime(run.startedAt)}</span>
      <Button
        variant="ghost"
        size="xs"
        aria-label={`Show the output of the last ${kind} of ${row.project.name}`}
        onClick={() => {
          onOutput(row, run);
        }}
      >
        Output…
      </Button>
    </span>
  );
}

/** Trust…, or Build… and Test…, or why nothing can run. */
export function RunActions({
  row,
  busy,
  onRun,
  onTrust,
}: { row: RunRow<Project> } & Omit<RunCellsProps, "onOutput">) {
  if (row.stack === null) {
    return <span className="text-caption text-muted-foreground">{row.unsupported}</span>;
  }
  if (!row.trusted) {
    if (!row.project.hasGit) {
      return (
        <span className="text-caption text-muted-foreground">
          Only git repositories can be trusted.
        </span>
      );
    }
    return (
      <Button
        variant="outline"
        size="xs"
        aria-disabled={busy}
        aria-label={`Trust ${row.project.name}`}
        onClick={() => {
          if (!busy) onTrust(row);
        }}
      >
        Trust…
      </Button>
    );
  }
  return (
    <span className="inline-flex gap-1">
      {RUN_KINDS.filter((kind) => row.kinds.includes(kind)).map((kind) => (
        <Button
          key={kind}
          variant="outline"
          size="xs"
          aria-disabled={busy}
          aria-label={`${KIND_LABELS[kind]} ${row.project.name}`}
          onClick={() => {
            if (!busy) onRun(row, kind);
          }}
        >
          {KIND_LABELS[kind]}…
        </Button>
      ))}
    </span>
  );
}
