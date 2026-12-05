import { ErrorPanel } from "@/components/common/ErrorPanel";
import { Fact, Panel } from "@/components/common/Panel";
import { runRows } from "@/core/health/runs";
import type { Project } from "@/core/types";
import { PATHS_IGNORE_CASE } from "@/lib/utils/platform";
import { LastRun, RunActions } from "./RunCells";
import { KIND_LABELS, RUN_KINDS } from "./runLabels";
import { useProjectRuns, useTrustedPaths } from "./runQueries";
import { useRunFlow } from "./useRunFlow";

export interface ProjectBuildsPanelProps {
  project: Project;
}

/** The project's last build and test, and running them on click when it's trusted (SPEC §10). */
export function ProjectBuildsPanel({ project }: ProjectBuildsPanelProps) {
  const runs = useProjectRuns();
  const trusted = useTrustedPaths();
  const flow = useRunFlow();
  const [row] = runRows([project], runs.data ?? [], trusted.data ?? [], PATHS_IGNORE_CASE);
  // Until both are known, "never run" or "not trusted" could be wrong.
  const known = runs.isSuccess && trusted.isSuccess;

  return (
    <Panel
      title="Builds and tests"
      meta={
        row && trusted.isSuccess ? (
          <RunActions row={row} busy={flow.busy} onRun={flow.prepare} onTrust={flow.trust} />
        ) : null
      }
    >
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
      {row && known ? (
        <>
          <dl className="flex flex-col">
            {RUN_KINDS.map((kind) => (
              <Fact key={kind} label={`Last ${KIND_LABELS[kind].toLowerCase()}`}>
                <LastRun row={row} kind={kind} onOutput={flow.showOutput} />
              </Fact>
            ))}
          </dl>
          <p className="text-caption text-muted-foreground">
            They run only when you click and confirm, only in repositories you trust, and only the
            stack&apos;s own command.
          </p>
        </>
      ) : row ? null : (
        <p className="text-small text-muted-foreground">
          DevLab found no stack in this project, so it has nothing to build.
        </p>
      )}
      {flow.dialogs}
    </Panel>
  );
}
