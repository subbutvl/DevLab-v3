import { useState } from "react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { statusFor } from "@/core/activity/status";
import { nextSort } from "@/core/health/sorting";
import {
  triage,
  viewTriageRows,
  type TriageRow,
  type TriageSort,
  type TriageView as View,
} from "@/core/health/triage";
import type { Project } from "@/core/types";
import { useActivitySettings } from "@/features/activity";
import { useNow } from "@/lib/hooks/useNow";
import { ArchiveDialog } from "./ArchiveDialog";
import { useArchive } from "./archiveQueries";
import { TriageGuide } from "./TriageGuide";
import { TriageSummary } from "./TriageSummary";
import { TriageTable } from "./TriageTable";

export interface TriageViewProps {
  projects: readonly Project[];
  view: View;
  onViewChange: (view: View) => void;
}

/** Names start A to Z and the lowest score first; activity starts with the newest. */
const startsDescending = (sort: TriageSort) => sort === "activity";

/**
 * Triage (SPEC-phase-7.md §7): which projects are active, dormant, at risk or safe to archive.
 * Nothing is changed here.
 */
export function TriageView({ projects, view, onViewChange }: TriageViewProps) {
  const { settings } = useActivitySettings();
  const now = useNow();
  const { rows, counts, missing } = triage(projects, (project) =>
    statusFor(project.lastActivityAt, settings.thresholds, now),
  );
  const shown = viewTriageRows(rows, view);
  const archive = useArchive();
  const [archiving, setArchiving] = useState<TriageRow<Project> | null>(null);
  const busy = archive.run.isPending || archive.unarchive.isPending;

  return (
    <>
      <TriageSummary
        counts={counts}
        missing={missing}
        selected={view.buckets}
        onToggle={(bucket) => {
          const buckets = view.buckets.includes(bucket)
            ? view.buckets.filter((b) => b !== bucket)
            : [...view.buckets, bucket];
          onViewChange({ ...view, buckets });
        }}
      />
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2 text-small">
        <Input
          type="search"
          aria-label="Search projects"
          placeholder="Search projects…"
          className="h-8 min-w-40 flex-1"
          value={view.query}
          onChange={(event) => {
            onViewChange({ ...view, query: event.target.value });
          }}
        />
        <span className="text-muted-foreground tabular-nums" aria-live="polite">
          {shown.length === rows.length
            ? `${String(rows.length)} projects`
            : `${String(shown.length)} of ${String(rows.length)} projects`}
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <p className="px-4 pt-3 pb-2 text-caption text-muted-foreground">
          What could be lost if a project's folder were gone, from git as of the last activity
          refresh. DevLab doesn't fetch, so a remote is only as current as its last fetch. Nothing
          is changed here.
        </p>
        <TriageGuide className="mx-4 mb-3" />
        {shown.length === 0 ? (
          <p className="px-4 py-6 text-center text-small text-muted-foreground">
            No projects match.
          </p>
        ) : (
          <TriageTable
            rows={shown}
            sort={view.sort}
            descending={view.descending}
            onSort={(sort) => {
              onViewChange({ ...view, ...nextSort(view, sort, startsDescending) });
            }}
            busy={busy}
            onArchive={setArchiving}
            onUnarchive={(project) => {
              archive.unarchive.mutate(project, {
                onSuccess: () => {
                  toast.success(`Unarchived ${project.name}`, {
                    description:
                      project.archive?.kind === "zipped"
                        ? "Its zip stays a zip. Unzip it by hand to work on it."
                        : undefined,
                  });
                },
              });
            }}
          />
        )}
      </div>
      {archiving ? (
        <ArchiveDialog
          project={archiving.project}
          bucket={archiving.bucket}
          archive={archive}
          onClose={() => {
            setArchiving(null);
          }}
        />
      ) : null}
    </>
  );
}
