import { Hammer, HardDrive, ListChecks, Package, Square, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { PageHeader } from "@/components/common/PageHeader";
import { SegmentedControl } from "@/components/common/SegmentedControl";
import { Button } from "@/components/ui/button";
import { DEFAULT_DEPENDENCY_VIEW, type DependencyView } from "@/core/health/dependencies";
import { DEFAULT_SIZE_VIEW, sizeRows, sizeTotals, type SizeView } from "@/core/health/sizes";
import { DEFAULT_TRIAGE_VIEW, type TriageView as TriageViewState } from "@/core/health/triage";
import type { Project } from "@/core/types";
import { useLauncher } from "@/features/launch";
import { useProjects } from "@/features/projects";
import { formatBytes, pluralize } from "@/lib/utils/format";
import { useCleanup } from "./cleanupQueries";
import { CleanupView } from "./CleanupView";
import { DependenciesView } from "./DependenciesView";
import { RunsView } from "./RunsView";
import { useMeasureSizes, useProjectSizes, type MeasureOutcome } from "./queries";
import { DiskView } from "./DiskView";
import { TriageView } from "./TriageView";

type View = "triage" | "disk" | "cleanup" | "dependencies" | "builds";

const VIEWS = [
  { value: "triage", label: "Triage", icon: ListChecks },
  { value: "disk", label: "Disk", icon: HardDrive },
  { value: "cleanup", label: "Cleanup", icon: Trash2 },
  { value: "dependencies", label: "Dependencies", icon: Package },
  { value: "builds", label: "Builds", icon: Hammer },
] as const;

/**
 * Health (SPEC-phase-7.md §4 to §10): which projects are at risk or safe to archive, how much
 * space each one takes, cleaning up build folders, dependencies, and builds and tests. Only
 * cleaning up, archiving and builds change anything, and only checking dependencies uses the
 * network, each after a confirmation.
 */
export function HealthPage() {
  const projects = useProjects();
  const sizes = useProjectSizes();
  const { measure, progress, cancel } = useMeasureSizes();
  const cleanup = useCleanup();
  const [view, setView] = useState<View>("triage");
  const [triageView, setTriageView] = useState<TriageViewState>(DEFAULT_TRIAGE_VIEW);
  const [sizeView, setSizeView] = useState<SizeView>(DEFAULT_SIZE_VIEW);
  const [depsView, setDepsView] = useState<DependencyView>(DEFAULT_DEPENDENCY_VIEW);
  const { reveal } = useLauncher();
  const [lastFailed, setLastFailed] = useState<MeasureOutcome["failed"]>([]);
  const list = projects.data ?? [];
  const rows = sizeRows(list, sizes.data ?? []);
  const totals = sizeTotals(rows);
  const busy = measure.isPending;
  const cleaning = cleanup.check.isPending || cleanup.clean.isPending;

  // Not blocked by a cleanup here: the cleanup itself measures again when it's done, from a
  // callback that may still see it running. The buttons check `cleaning` instead.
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
          <>
            <SegmentedControl label="View" options={VIEWS} value={view} onChange={setView} />
            {busy ? (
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
                aria-disabled={list.length === 0 || cleaning}
                onClick={() => {
                  if (!cleaning) start(list);
                }}
              >
                <HardDrive aria-hidden />
                Measure all
              </Button>
            )}
          </>
        }
      />
      <div className="shrink-0">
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
      </div>
      {/* All stay mounted, so a cleanup finishes even in another view. */}
      <div hidden={view !== "triage"} className="flex min-h-0 flex-1 flex-col">
        {projects.isSuccess && list.length === 0 ? (
          <EmptyState
            icon={ListChecks}
            title="No projects yet"
            hint="Import projects first. Then DevLab shows which ones are at risk and which ones are safe to archive."
          />
        ) : (
          <TriageView projects={list} view={triageView} onViewChange={setTriageView} />
        )}
      </div>
      <div hidden={view !== "disk"} className="flex min-h-0 flex-1 flex-col">
        {projects.isSuccess && list.length === 0 ? (
          <EmptyState
            icon={HardDrive}
            title="No projects yet"
            hint="Import projects first. Then DevLab can measure how much space they and their build folders take."
          />
        ) : (
          <DiskView
            rows={rows}
            view={sizeView}
            onViewChange={setSizeView}
            busy={busy || cleaning}
            onMeasure={(project) => {
              start([project]);
            }}
            onReveal={reveal}
          />
        )}
      </div>
      <div hidden={view !== "cleanup"} className="flex min-h-0 flex-1 flex-col">
        <CleanupView
          projects={list}
          sizes={sizes.data ?? []}
          cleanup={cleanup}
          measuring={busy}
          onMeasure={start}
        />
      </div>
      <div hidden={view !== "dependencies"} className="flex min-h-0 flex-1 flex-col">
        <DependenciesView projects={list} view={depsView} onViewChange={setDepsView} />
      </div>
      <div hidden={view !== "builds"} className="flex min-h-0 flex-1 flex-col">
        <RunsView projects={list} />
      </div>
    </div>
  );
}
