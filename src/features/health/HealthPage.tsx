import { HardDrive, Square } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { PageHeader } from "@/components/common/PageHeader";
import { Button } from "@/components/ui/button";
import { sizeRows, sizeTotals } from "@/core/health/sizes";
import type { Project } from "@/core/types";
import { useProjects } from "@/features/projects";
import { formatBytes, pluralize } from "@/lib/utils/format";
import { useMeasureSizes, useProjectSizes, type MeasureOutcome } from "./queries";
import { SizeTable } from "./SizeTable";

/** Health (SPEC-phase-7.md §4): how much space each project takes. Nothing is changed. */
export function HealthPage() {
  const projects = useProjects();
  const sizes = useProjectSizes();
  const { measure, progress, cancel } = useMeasureSizes();
  const [lastFailed, setLastFailed] = useState<MeasureOutcome["failed"]>([]);
  const list = projects.data ?? [];
  const rows = sizeRows(list, sizes.data ?? []);
  const totals = sizeTotals(rows);
  const busy = measure.isPending;

  const start = (targets: readonly Project[]) => {
    if (busy || targets.length === 0) return;
    measure.mutate(targets, {
      onSuccess: (outcome) => {
        setLastFailed(outcome.failed);
        const done = `Measured ${pluralize(outcome.measured, "project")}`;
        if (outcome.cancelled) toast(`${done} before it was cancelled`);
        else if (outcome.failed.length > 0) toast.warning(`${done}. Some couldn't be measured.`);
        else toast.success(done);
      },
    });
  };

  const meta =
    totals.measured > 0
      ? `${formatBytes(totals.totalBytes)} in ${pluralize(totals.measured, "measured project")} · ${formatBytes(totals.artifactBytes)} in build folders`
      : undefined;
  const count = progress ? `${progress.projectIndex + 1} of ${progress.projectCount}` : "";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        title="Health"
        meta={meta}
        actions={
          busy ? (
            <>
              <span role="status" className="text-small text-muted-foreground">
                Measuring… {count}
              </span>
              <Button variant="outline" size="sm" onClick={cancel}>
                <Square aria-hidden />
                Cancel
              </Button>
            </>
          ) : (
            <Button
              variant="outline"
              size="sm"
              aria-disabled={list.length === 0}
              onClick={() => {
                start(list);
              }}
            >
              <HardDrive aria-hidden />
              Measure all
            </Button>
          )
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto">
        {projects.isError ? (
          <ErrorPanel
            title="Couldn't load the projects"
            error={projects.error}
            onRetry={() => void projects.refetch()}
          />
        ) : null}
        {sizes.isError ? (
          <ErrorPanel
            title="Couldn't load the sizes"
            error={sizes.error}
            onRetry={() => void sizes.refetch()}
          />
        ) : null}
        {lastFailed.length > 0 ? (
          <div role="alert" className="mx-4 mt-3 rounded-md border border-destructive/40 p-3">
            <p className="text-small font-medium">These couldn't be measured:</p>
            <ul className="mt-1 list-disc pl-5 text-small">
              {lastFailed.map(({ name, message }) => (
                <li key={name}>
                  {name}: {message}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {projects.isSuccess && list.length === 0 ? (
          <EmptyState
            icon={HardDrive}
            title="No projects yet"
            hint="Import projects first. Then DevLab can measure how much space they and their build folders take."
          />
        ) : (
          <>
            <p className="px-4 pt-3 pb-2 text-caption text-muted-foreground">
              Sizes of the files, without links. Build folders, such as node_modules, can be created
              again by building the project. Nothing is changed here.
            </p>
            <SizeTable
              rows={rows}
              busy={busy}
              onMeasure={(project) => {
                start([project]);
              }}
            />
          </>
        )}
      </div>
    </div>
  );
}
