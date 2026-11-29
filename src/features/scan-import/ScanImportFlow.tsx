import { CircleCheck, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { ScanRootWithCount } from "@/db/scanRoots";
import { formatErrorDetails } from "@/lib/ipc/errors";
import { pluralize } from "@/lib/utils/format";
import { useImportTargets } from "./queries";
import { ReviewTable } from "./ReviewTable";
import { ScanProgressView } from "./ScanProgressView";
import { useScanImport } from "./useScanImport";

export interface ScanImportFlowProps {
  /** Roots to scan; read once when the flow starts. */
  roots: ScanRootWithCount[];
  /** After import (with the number imported) or after "No new projects found". */
  onDone: (imported: number) => void;
  /** The user cancelled the scan or the review. */
  onCancel: () => void;
}

/** Scan → review → import. Used by onboarding and Settings → Scan roots. */
export function ScanImportFlow({ roots, onDone, onCancel }: ScanImportFlowProps) {
  const { state, start, cancel, runImport } = useScanImport();
  const targets = useImportTargets();
  const [initialRoots] = useState(roots);

  useEffect(() => {
    void start(initialRoots);
  }, [start, initialRoots]);

  const cancelled = state.phase === "idle" && state.cancelled;
  useEffect(() => {
    if (cancelled) onCancel();
  }, [cancelled, onCancel]);

  switch (state.phase) {
    case "idle":
    case "scanning":
      return (
        <ScanProgressView
          phase="scanning"
          progress={state.phase === "scanning" ? state.progress : null}
          onCancel={cancel}
        />
      );
    case "detecting":
      return <ScanProgressView phase="detecting" done={state.done} total={state.total} />;
    case "error":
      return (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-md border border-destructive/40 bg-destructive/5 p-4"
        >
          <div className="flex items-center gap-2">
            <TriangleAlert className="size-4 text-destructive" aria-hidden />
            <h2 className="text-title">The scan failed</h2>
          </div>
          <p className="font-mono text-small whitespace-pre-wrap text-muted-foreground">
            {formatErrorDetails(state.error)}
          </p>
          <div className="flex gap-1.5">
            <Button variant="outline" onClick={onCancel}>
              Back
            </Button>
            <Button onClick={() => void start(initialRoots)}>Try again</Button>
          </div>
        </div>
      );
    case "review": {
      if (state.drafts.length === 0) {
        const notes = [
          state.updated > 0 ? `${pluralize(state.updated, "known project")} updated` : null,
          state.missing > 0 ? `${pluralize(state.missing, "project")} marked missing` : null,
        ].filter(Boolean);
        return (
          <div className="flex flex-col items-start gap-3">
            <div className="flex items-center gap-2">
              <CircleCheck className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden />
              <h2 className="text-title">No new projects found</h2>
            </div>
            {notes.length > 0 ? (
              <p className="text-small text-muted-foreground">{notes.join(" · ")}.</p>
            ) : null}
            <Button
              onClick={() => {
                onDone(0);
              }}
            >
              Done
            </Button>
          </div>
        );
      }
      if (targets.isError) {
        return (
          <p role="alert" className="text-small text-destructive">
            Couldn't load workspaces: {targets.error.message}
          </p>
        );
      }
      if (!targets.data) {
        return <p className="text-small text-muted-foreground">Loading workspaces…</p>;
      }
      return (
        <div className="flex min-h-0 flex-col gap-2">
          <p className="text-small text-muted-foreground">
            Found {pluralize(state.drafts.length, "new project")}. Uncheck any you don't want in
            DevLab.
          </p>
          <ReviewTable
            drafts={state.drafts}
            roots={initialRoots}
            workspaces={targets.data}
            importing={state.importing}
            onCancel={onCancel}
            onImport={(items) => {
              runImport(items).then(
                (count) => {
                  toast.success(`Imported ${pluralize(count, "project")}`);
                  onDone(count);
                },
                () => undefined, // shown by the error state
              );
            }}
          />
        </div>
      );
    }
  }
}
