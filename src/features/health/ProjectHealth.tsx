import { sizeRows } from "@/core/health/sizes";
import type { Project } from "@/core/types";
import { toast } from "sonner";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { useCleanup } from "./cleanupQueries";
import { ProjectBuildsPanel } from "./ProjectBuildsPanel";
import { ProjectCleanupPanel } from "./ProjectCleanupPanel";
import { ProjectDependenciesPanel } from "./ProjectDependenciesPanel";
import { ProjectDiskPanel } from "./ProjectDiskPanel";
import { ProjectTriagePanel } from "./ProjectTriagePanel";
import { useMeasureSizes, useProjectSizes } from "./queries";

export interface ProjectHealthProps {
  project: Project;
  /** Why its folder can't be used, or null. */
  unavailable: string | null;
}

/** One project's health (SPEC-phase-7.md §11): the Health page's views for this project. */
export function ProjectHealth({ project, unavailable }: ProjectHealthProps) {
  const sizes = useProjectSizes();
  const { measure, cancel } = useMeasureSizes();
  const cleanup = useCleanup();
  const [row] = sizeRows([project], sizes.data ?? []);
  const measuring = measure.isPending;
  const cleaning = cleanup.check.isPending || cleanup.clean.isPending;

  const start = () => {
    if (measuring) return;
    measure.mutate([project], {
      onSuccess: (outcome) => {
        const failed = outcome.failed[0];
        if (failed) toast.warning(`Couldn't measure ${project.name}: ${failed.message}`);
        else if (outcome.cancelled) toast("Measuring was cancelled");
      },
    });
  };

  return (
    <div className="grid min-w-0 grid-cols-1 content-start gap-3 lg:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-3">
        <ProjectTriagePanel project={project} />
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        {sizes.isError ? (
          <ErrorPanel
            title="Couldn't load the sizes"
            error={sizes.error}
            onRetry={() => void sizes.refetch()}
          />
        ) : null}
        {unavailable !== null ? (
          <p className="rounded-lg border p-3 text-small text-muted-foreground">
            Disk usage, cleanup, dependencies and builds need the project&apos;s folder.{" "}
            {unavailable}.
          </p>
        ) : row ? (
          <>
            <ProjectDiskPanel
              row={row}
              busy={measuring || cleaning}
              measuring={measuring}
              onMeasure={start}
              onCancel={cancel}
            />
            <ProjectCleanupPanel
              row={row}
              cleanup={cleanup}
              measuring={measuring}
              onMeasure={start}
            />
            <ProjectDependenciesPanel project={project} />
            <ProjectBuildsPanel project={project} />
          </>
        ) : null}
      </div>
    </div>
  );
}
