import { useState } from "react";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { Input } from "@/components/ui/input";
import { runRows, viewRunRows } from "@/core/health/runs";
import type { Project } from "@/core/types";
import { PATHS_IGNORE_CASE } from "@/lib/utils/platform";
import { useProjectRuns, useTrustedPaths } from "./runQueries";
import { RunsTable } from "./RunsTable";
import { useRunFlow } from "./useRunFlow";

export interface RunsViewProps {
  projects: readonly Project[];
}

/**
 * Builds (SPEC-phase-7.md §10): the last build and test of each project, and running them on
 * click, only in trusted projects and after a confirmation (ADR-0015).
 */
export function RunsView({ projects }: RunsViewProps) {
  const runs = useProjectRuns();
  const trusted = useTrustedPaths();
  const flow = useRunFlow();
  const [query, setQuery] = useState("");
  const rows = runRows(projects, runs.data ?? [], trusted.data ?? [], PATHS_IGNORE_CASE);
  const shown = viewRunRows(rows, query);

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
            busy={flow.busy}
            onRun={flow.prepare}
            onTrust={flow.trust}
            onOutput={flow.showOutput}
          />
        )}
      </div>
      {flow.dialogs}
    </>
  );
}
