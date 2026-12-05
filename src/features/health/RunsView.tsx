import { useState } from "react";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { Input } from "@/components/ui/input";
import { runRows, viewRunRows, type RunRow, type StoredRun } from "@/core/health/runs";
import type { RunKind } from "@/core/providers/types";
import type { Project } from "@/core/types";
import type { RunPlan } from "@/lib/ipc/runs";
import { PATHS_IGNORE_CASE } from "@/lib/utils/platform";
import { toastError } from "@/lib/utils/toast";
import { RunConfirm } from "./RunConfirm";
import { RunsTable } from "./RunsTable";
import { RunOutput } from "./RunOutput";
import { KIND_LABELS } from "./runLabels";
import {
  usePlanRun,
  useProjectRuns,
  useRunCommand,
  useTrust,
  useTrustedPaths,
  type RunTarget,
} from "./runQueries";

export interface RunsViewProps {
  projects: readonly Project[];
}

interface Active {
  target: RunTarget;
  plan: RunPlan;
  /** Null while it runs. */
  result: StoredRun | null;
}

function runTitle(target: Pick<RunTarget, "kind" | "project">): string {
  return `${KIND_LABELS[target.kind]} of ${target.project.name}`;
}

/**
 * Builds (SPEC-phase-7.md §10): the last build and test of each project, and running them on
 * click, only in trusted projects and after a confirmation (ADR-0015).
 */
export function RunsView({ projects }: RunsViewProps) {
  const runs = useProjectRuns();
  const trusted = useTrustedPaths();
  const trust = useTrust();
  const planRun = usePlanRun();
  const { run, lines, stop } = useRunCommand();
  const [query, setQuery] = useState("");
  const [confirming, setConfirming] = useState<{ target: RunTarget; plan: RunPlan } | null>(null);
  const [active, setActive] = useState<Active | null>(null);
  const [stored, setStored] = useState<{ row: RunRow<Project>; run: StoredRun } | null>(null);
  const rows = runRows(projects, runs.data ?? [], trusted.data ?? [], PATHS_IGNORE_CASE);
  const shown = viewRunRows(rows, query);
  const busy = run.isPending || planRun.isPending || trust.isPending;

  const prepare = (row: RunRow<Project>, kind: RunKind) => {
    if (row.stack === null || row.tool === null) return;
    const target: RunTarget = { project: row.project, stack: row.stack, tool: row.tool, kind };
    planRun.mutate(target, {
      onSuccess: (plan) => {
        setConfirming({ target, plan });
      },
      onError: (error) => {
        toastError(`Couldn't prepare the ${kind}`, error);
      },
    });
  };

  const start = (target: RunTarget, plan: RunPlan) => {
    setActive({ target, plan, result: null });
    run.mutate(
      { target, plan },
      {
        onSuccess: (result) => {
          setActive({ target, plan, result });
        },
        onError: (error) => {
          setActive(null);
          toastError(`Couldn't run the ${target.kind}`, error);
        },
      },
    );
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2 text-small">
        <Input
          type="search"
          aria-label="Search projects"
          placeholder="Search projects…"
          className="h-8 min-w-40 flex-1"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
          }}
        />
        <span className="text-muted-foreground tabular-nums">
          {shown.length === rows.length
            ? `${String(rows.length)} projects`
            : `${String(shown.length)} of ${String(rows.length)} projects`}
        </span>
      </div>
      {runs.isError ? (
        <ErrorPanel
          title="Couldn't load the last builds"
          error={runs.error}
          onRetry={() => void runs.refetch()}
        />
      ) : null}
      {trusted.isError ? (
        <ErrorPanel
          title="Couldn't load the trusted repositories"
          error={trusted.error}
          onRetry={() => void trusted.refetch()}
        />
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <p className="px-4 pt-3 pb-2 text-caption text-muted-foreground">
          Builds and tests run only when you click and confirm, only in repositories you trust, and
          only the stack&apos;s own command. One runs at a time, for at most 20 minutes.
        </p>
        {shown.length === 0 ? (
          <p className="px-4 py-6 text-center text-small text-muted-foreground">
            {rows.length === 0 ? "No projects with a stack yet." : "No projects match."}
          </p>
        ) : (
          <RunsTable
            rows={shown}
            busy={busy}
            onRun={prepare}
            onTrust={(row) => {
              trust.mutate(row.project);
            }}
            onOutput={(row, last) => {
              setStored({ row, run: last });
            }}
          />
        )}
      </div>
      {confirming ? (
        <RunConfirm
          target={confirming.target}
          plan={confirming.plan}
          onClose={() => {
            setConfirming(null);
          }}
          onConfirm={() => {
            start(confirming.target, confirming.plan);
          }}
        />
      ) : null}
      {active ? (
        <RunOutput
          title={runTitle(active.target)}
          commandLine={active.plan.commandLine}
          lines={lines}
          run={active.result}
          onStop={stop}
          onClose={() => {
            setActive(null);
          }}
        />
      ) : null}
      {stored ? (
        <RunOutput
          title={runTitle({ kind: stored.run.kind, project: stored.row.project })}
          commandLine={stored.run.commandLine}
          lines={stored.run.output}
          run={stored.run}
          onClose={() => {
            setStored(null);
          }}
        />
      ) : null}
    </>
  );
}
