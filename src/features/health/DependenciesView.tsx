import { useState } from "react";
import { toast } from "sonner";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import {
  dependencyRows,
  viewDependencyRows,
  type DependencyRow,
  type DependencySort,
  type DependencyView as View,
} from "@/core/health/dependencies";
import { nextSort } from "@/core/health/sorting";
import type { Project } from "@/core/types";
import { useNow } from "@/lib/hooks/useNow";
import { pluralize } from "@/lib/utils/format";
import { DependenciesTable } from "./DependenciesTable";
import { DependenciesToolbar } from "./DependenciesToolbar";
import { DependencyConfirm, type Skipped } from "./DependencyConfirm";
import { DependencyDetails } from "./DependencyDetails";
import { useCheckDependencies, useDependencyChecks, type CheckTarget } from "./dependencyQueries";

export interface DependenciesViewProps {
  projects: readonly Project[];
  view: View;
  onViewChange: (view: View) => void;
}

/** Counts start with the most; names A to Z; the newest check first. */
const startsDescending = (sort: DependencySort) => sort !== "name";

interface Review {
  targets: CheckTarget[];
  skipped: Skipped[];
}

function review(rows: readonly DependencyRow<Project>[]): Review {
  const targets: CheckTarget[] = [];
  const skipped: Skipped[] = [];
  for (const row of rows) {
    for (const stack of row.stacks) {
      const name =
        stack.stack.root === "" ? row.project.name : `${row.project.name}/${stack.stack.root}`;
      if (stack.check)
        targets.push({ project: row.project, stack: stack.stack, check: stack.check });
      else skipped.push({ name, reason: stack.unsupported ?? "It can't be checked." });
    }
  }
  return { targets, skipped };
}

/**
 * Dependencies (SPEC-phase-7.md §9): runtimes and their support, and packages checked against
 * a registry, only after a confirmation (ADR-0014).
 */
export function DependenciesView({ projects, view, onViewChange }: DependenciesViewProps) {
  const now = useNow();
  const checks = useDependencyChecks();
  const { run, progress, cancel } = useCheckDependencies();
  const rows = dependencyRows(projects, checks.data ?? [], now);
  const shown = viewDependencyRows(rows, view);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [confirming, setConfirming] = useState<Review | null>(null);
  const [details, setDetails] = useState<DependencyRow<Project> | null>(null);
  const running = run.isPending;
  // Only rows that still exist and can be checked count.
  const chosen = rows.filter((row) => row.checkable && selected.has(row.project.id));

  const select = (ids: readonly string[], on: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  };

  return (
    <>
      <DependenciesToolbar
        view={view}
        onChange={onViewChange}
        shown={shown.length}
        total={rows.length}
        selected={chosen.length}
        progress={progress}
        running={running}
        onCheck={() => {
          setConfirming(review(chosen));
        }}
        onCancel={cancel}
      />
      {checks.isError ? (
        <ErrorPanel
          title="Couldn't load the last checks"
          error={checks.error}
          onRetry={() => void checks.refetch()}
        />
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <p className="px-4 pt-3 pb-2 text-caption text-muted-foreground">
          Runtimes are read from the projects, without the network. Packages are only checked when
          you select projects and confirm: that asks a package registry. Nothing is installed or
          changed.
        </p>
        {shown.length === 0 ? (
          <p className="px-4 py-6 text-center text-small text-muted-foreground">
            {rows.length === 0 ? "No projects with a stack yet." : "No projects match."}
          </p>
        ) : (
          <DependenciesTable
            rows={shown}
            sort={view.sort}
            descending={view.descending}
            onSort={(sort) => {
              onViewChange({ ...view, ...nextSort(view, sort, startsDescending) });
            }}
            selected={selected}
            onSelect={(id, on) => {
              select([id], on);
            }}
            onSelectAll={(on) => {
              select(
                shown.filter((row) => row.checkable).map((row) => row.project.id),
                on,
              );
            }}
            onDetails={setDetails}
            busy={running}
          />
        )}
      </div>
      {confirming ? (
        <DependencyConfirm
          targets={confirming.targets}
          skipped={confirming.skipped}
          onClose={() => {
            setConfirming(null);
          }}
          onConfirm={() => {
            const { targets } = confirming;
            setConfirming(null);
            run.mutate(targets, {
              onSuccess: (outcome) => {
                const done = `Finished ${pluralize(outcome.checked, "check")}`;
                if (outcome.cancelled) toast(`${done} before it was cancelled`);
                else if (outcome.failed > 0) {
                  toast.warning(`${done}. ${pluralize(outcome.failed, "check")} failed.`);
                } else toast.success(done);
              },
            });
          }}
        />
      ) : null}
      {details ? (
        <DependencyDetails
          row={rows.find((row) => row.project.id === details.project.id) ?? details}
          onClose={() => {
            setDetails(null);
          }}
        />
      ) : null}
    </>
  );
}
