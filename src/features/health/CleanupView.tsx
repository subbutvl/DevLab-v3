import { Square, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/common/EmptyState";
import { Button } from "@/components/ui/button";
import { statusFor } from "@/core/activity/status";
import {
  cleanupCandidates,
  DEFAULT_CLEANUP_FILTERS,
  sortCandidates,
  type CleanupSort,
  type CleanupFilters as Filters,
  type CleanupReview,
} from "@/core/health/cleanup";
import type { ProjectSize } from "@/core/health/sizes";
import { nextSort } from "@/core/health/sorting";
import type { Project } from "@/core/types";
import { useActivitySettings } from "@/features/activity";
import { revealFile } from "@/lib/ipc/files";
import { useNow } from "@/lib/hooks/useNow";
import { formatBytes, pluralize } from "@/lib/utils/format";
import { TRASH_NAME } from "@/lib/utils/platform";
import { toastError } from "@/lib/utils/toast";
import { CleanupConfirm } from "./CleanupConfirm";
import { CleanupFilters } from "./CleanupFilters";
import type { useCleanup } from "./cleanupQueries";
import { CleanupTable } from "./CleanupTable";

export interface CleanupViewProps {
  projects: readonly Project[];
  sizes: readonly ProjectSize[];
  cleanup: ReturnType<typeof useCleanup>;
  /** Measuring is running, so nothing else may start. */
  measuring: boolean;
  onMeasure: (projects: readonly Project[]) => void;
}

/** Cleanup (SPEC-phase-7.md §5): build folders to move to the trash, after a confirmation. */
export function CleanupView({ projects, sizes, cleanup, measuring, onMeasure }: CleanupViewProps) {
  const { settings } = useActivitySettings();
  const now = useNow();
  const [filters, setFilters] = useState<Filters>(DEFAULT_CLEANUP_FILTERS);
  const [unchecked, setUnchecked] = useState<ReadonlySet<string>>(new Set());
  const [review, setReview] = useState<CleanupReview<Project> | null>(null);
  const [sorting, setSorting] = useState<{ sort: CleanupSort; descending: boolean }>({
    sort: "size",
    descending: true,
  });
  const [stayed, setStayed] = useState<{ name: string; reason: string }[]>([]);
  const { check, clean, progress, cancel } = cleanup;

  const list = cleanupCandidates(
    projects,
    sizes,
    (project) => statusFor(project.lastActivityAt, settings.thresholds, now),
    filters,
  );
  const checked = list.candidates.filter((c) => !unchecked.has(c.key));
  const checkedBytes = checked.reduce((sum, c) => sum + c.bytes, 0);
  const working = check.isPending || clean.isPending;
  const busy = working || measuring;

  const startCheck = () => {
    if (busy || checked.length === 0) return;
    setStayed([]);
    check.mutate(checked, {
      onSuccess: (result) => {
        const named = result.stay.map((f) => ({
          name: `${f.project.name}/${f.path}`,
          reason: f.reason,
        }));
        if (result.cancelled) {
          toast("Checking was cancelled. Nothing was moved.");
        } else if (result.move.length === 0) {
          setStayed(named);
          toast.warning("None of these folders can be moved.");
        } else {
          setReview(result);
        }
      },
    });
  };

  const confirm = (confirmed: CleanupReview<Project>) => {
    clean.mutate(confirmed.move, {
      onSuccess: (outcome) => {
        setStayed([
          ...confirmed.stay.map((f) => ({ name: `${f.project.name}/${f.path}`, reason: f.reason })),
          ...outcome.failed.map((f) => ({ name: `${f.project.name}/${f.path}`, reason: f.reason })),
        ]);
        const done = `Moved ${pluralize(outcome.moved.length, "build folder")} to the ${TRASH_NAME}, freeing ${formatBytes(outcome.freedBytes)}`;
        if (outcome.cancelled) toast(`${done}. Then it was cancelled.`);
        else if (outcome.failed.length > 0) toast.warning(`${done}. Some couldn't be moved.`);
        else toast.success(done);
        // So the sizes are current. Measuring changes nothing.
        const cleaned = new Set([...outcome.moved, ...outcome.failed].map((f) => f.project.id));
        const again = projects.filter((p) => cleaned.has(p.id));
        if (again.length > 0) onMeasure(again);
      },
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <CleanupFilters filters={filters} names={list.names} onChange={setFilters} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        {stayed.length > 0 ? (
          <div role="alert" className="mx-4 mt-3 rounded-md border border-destructive/40 p-3">
            <p className="text-small font-medium">These stayed where they are:</p>
            <ul className="mt-1 list-disc pl-5 text-small">
              {stayed.map(({ name, reason }) => (
                <li key={name}>
                  {name}: {reason}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {list.unmeasured.length > 0 ? (
          <div className="mx-4 mt-3 flex flex-wrap items-center gap-2 text-small text-muted-foreground">
            <span>
              {pluralize(list.unmeasured.length, "matching project")}{" "}
              {list.unmeasured.length === 1 ? "isn't" : "aren't"} measured yet.
            </span>
            <Button
              variant="outline"
              size="xs"
              aria-disabled={busy}
              onClick={() => {
                if (!busy) onMeasure(list.unmeasured);
              }}
            >
              Measure {list.unmeasured.length === 1 ? "it" : "them"}
            </Button>
          </div>
        ) : null}
        {list.candidates.length === 0 ? (
          <EmptyState
            icon={Trash2}
            title="No build folders match"
            hint="Change the filters, or measure projects first. Only measured build folders that take space are listed."
          />
        ) : (
          <CleanupTable
            candidates={sortCandidates(list.candidates, sorting.sort, sorting.descending)}
            sort={sorting.sort}
            descending={sorting.descending}
            onSort={(sort) => {
              setSorting(nextSort(sorting, sort, (value) => value === "size"));
            }}
            onReveal={({ project, path }) => {
              revealFile(project.path, path).catch((error: unknown) => {
                toastError(`Couldn't show ${project.name}/${path}`, error);
              });
            }}
            unchecked={unchecked}
            onCheck={(keys, on) => {
              const next = new Set(unchecked);
              for (const key of keys) {
                if (on) next.delete(key);
                else next.add(key);
              }
              setUnchecked(next);
            }}
          />
        )}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t px-4 py-2 text-small">
        {working ? (
          <>
            <span role="status" className="text-muted-foreground">
              {check.isPending ? "Checking…" : "Moving…"}{" "}
              {progress ? `${String(progress.done)} of ${String(progress.total)}` : ""}
            </span>
            <Button variant="outline" size="sm" onClick={cancel}>
              <Square aria-hidden />
              Cancel
            </Button>
          </>
        ) : (
          <>
            <span className="text-muted-foreground">
              {pluralize(checked.length, "folder")} checked · {formatBytes(checkedBytes)}
            </span>
            <Button
              variant="destructive"
              size="sm"
              aria-disabled={busy || checked.length === 0}
              onClick={startCheck}
            >
              <Trash2 aria-hidden />
              Clean up…
            </Button>
          </>
        )}
      </div>
      {review ? (
        <CleanupConfirm
          review={review}
          onConfirm={() => {
            confirm(review);
          }}
          onClose={() => {
            setReview(null);
          }}
        />
      ) : null}
    </div>
  );
}
