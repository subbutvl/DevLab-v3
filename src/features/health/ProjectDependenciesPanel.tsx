import { PackageSearch, Square } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { FlagBadge } from "@/components/common/FlagBadge";
import { Fact, Panel } from "@/components/common/Panel";
import { Button } from "@/components/ui/button";
import { dependencyRows } from "@/core/health/dependencies";
import type { Project } from "@/core/types";
import { useNow } from "@/lib/hooks/useNow";
import { formatRelativeTime, pluralize } from "@/lib/utils/format";
import { SEVERITY_LABELS } from "./dependencyLabels";
import { DependencyConfirm } from "./DependencyConfirm";
import { DependencyDetails } from "./DependencyDetails";
import { useCheckDependencies, useDependencyChecks, type CheckTarget } from "./dependencyQueries";
import { Runtimes } from "./RuntimeList";

export interface ProjectDependenciesPanelProps {
  project: Project;
}

/** The project's runtimes, and its packages checked against a registry on click (SPEC §9). */
export function ProjectDependenciesPanel({ project }: ProjectDependenciesPanelProps) {
  const now = useNow();
  const checks = useDependencyChecks();
  const { run, progress, cancel } = useCheckDependencies();
  const [confirming, setConfirming] = useState(false);
  const [details, setDetails] = useState(false);
  const [row] = dependencyRows([project], checks.data ?? [], now);
  const running = run.isPending;

  if (!row) {
    return (
      <Panel title="Dependencies">
        <p className="text-small text-muted-foreground">
          DevLab found no stack in this project, so it has nothing to check.
        </p>
      </Panel>
    );
  }
  const targets: CheckTarget[] = row.stacks.flatMap((stack) =>
    stack.check ? [{ project, stack: stack.stack, check: stack.check }] : [],
  );
  const skipped = row.stacks
    .filter((stack) => stack.check === null)
    .map((stack) => ({
      name: stack.stack.root === "" ? project.name : `${project.name}/${stack.stack.root}`,
      reason: stack.unsupported ?? "It can't be checked.",
    }));
  const unsupported = [...new Set(skipped.map((s) => s.reason))].join(" ");

  return (
    <Panel
      title="Dependencies"
      meta={
        running ? (
          <Button variant="outline" size="xs" onClick={cancel}>
            <Square aria-hidden />
            Cancel
          </Button>
        ) : row.checkable ? (
          <Button
            variant="outline"
            size="xs"
            onClick={() => {
              setConfirming(true);
            }}
          >
            <PackageSearch aria-hidden />
            Check packages…
          </Button>
        ) : null
      }
    >
      {checks.isError ? (
        <ErrorPanel
          title="Couldn't load the last checks"
          error={checks.error}
          onRetry={() => void checks.refetch()}
        />
      ) : null}
      <dl className="flex flex-col">
        <Fact label="Runtime">
          <Runtimes runtimes={row.runtimes} />
        </Fact>
        <Fact label="Packages">
          {!row.checkable ? (
            <span className="text-muted-foreground">{unsupported}</span>
          ) : running ? (
            <span role="status" className="text-muted-foreground">
              Checking…{" "}
              {progress ? `${String(progress.index + 1)} of ${String(progress.count)}` : ""}
            </span>
          ) : checks.isPending || checks.isError ? (
            <span className="text-muted-foreground">Unknown</span>
          ) : row.checkedAt === null ? (
            <span className="text-muted-foreground">Not checked</span>
          ) : row.failed > 0 ? (
            <span className="text-amber-700 dark:text-amber-400">The last check failed</span>
          ) : (
            <span className="tabular-nums">
              {pluralize(row.outdated ?? 0, "outdated package")},{" "}
              {pluralize(row.vulnerable ?? 0, "vulnerable one", "vulnerable ones")}
              {row.worst === null ? "" : ` (worst: ${SEVERITY_LABELS[row.worst].toLowerCase()})`}
            </span>
          )}
        </Fact>
        {row.checkedAt === null ? null : (
          <Fact label="Checked">
            {formatRelativeTime(row.checkedAt)}
            {row.old ? (
              <FlagBadge
                label="Old"
                tone="warning"
                description="Older than 7 days, or than the last scan. Check again for current results."
              />
            ) : null}
            <Button
              variant="ghost"
              size="xs"
              className="ml-auto"
              onClick={() => {
                setDetails(true);
              }}
            >
              Packages…
            </Button>
          </Fact>
        )}
      </dl>
      {row.checkable ? (
        <p className="text-caption text-muted-foreground">
          Checking asks a package registry over the network, only after you confirm. Nothing is
          installed or changed.
        </p>
      ) : null}
      {confirming ? (
        <DependencyConfirm
          targets={targets}
          skipped={skipped}
          onClose={() => {
            setConfirming(false);
          }}
          onConfirm={() => {
            setConfirming(false);
            run.mutate(targets, {
              onSuccess: (outcome) => {
                if (outcome.cancelled) toast("The check was cancelled");
                else if (outcome.failed > 0) toast.warning("The check failed. Packages… says why.");
                else toast.success(`Checked the packages of ${project.name}`);
              },
            });
          }}
        />
      ) : null}
      {details ? (
        <DependencyDetails
          row={row}
          onClose={() => {
            setDetails(false);
          }}
        />
      ) : null}
    </Panel>
  );
}
