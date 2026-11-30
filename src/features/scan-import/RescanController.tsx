import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ScanRootWithCount } from "@/db/scanRoots";
import { useScanStore } from "@/lib/stores/scan";
import { pluralize } from "@/lib/utils/format";
import { toastError } from "@/lib/utils/toast";
import { fetchScanRoots } from "./api";
import { ReviewStep } from "./ReviewStep";
import { useScanImport } from "./useScanImport";

/**
 * "Rescan" (SPEC-phase-1.md §6): scans every root in the background, with progress in the
 * sidebar. A dialog opens only when there are new projects to review. Mounted once in the
 * app shell; started through `useScanStore().requestRescan()`.
 */
export function RescanController() {
  const { state, start, reset, runImport } = useScanImport();
  const [roots, setRoots] = useState<ScanRootWithCount[]>([]);
  const running = useRef(false);
  const reviewing = useRef(false);
  useEffect(() => {
    reviewing.current = state.phase === "review";
  }, [state.phase]);

  const rescan = useCallback(async () => {
    // One scan at a time, and never discard a review (or import) that is in progress.
    if (running.current || reviewing.current || useScanStore.getState().activity) return;
    running.current = true;
    try {
      const allRoots = await fetchScanRoots();
      if (allRoots.length === 0) {
        toast.info("Add a folder to scan first");
        return;
      }
      setRoots(allRoots);
      const outcome = await start(allRoots);

      if (outcome?.phase === "review" && outcome.drafts.length === 0) {
        const notes = [
          `${pluralize(outcome.updated, "project")} updated`,
          outcome.missing > 0 ? `${String(outcome.missing)} missing` : null,
        ].filter(Boolean);
        toast.success("Rescan finished", { description: notes.join(" · ") });
        reset();
      } else if (outcome?.phase === "idle" && outcome.cancelled) {
        toast.info("Rescan cancelled");
      }
    } catch (error) {
      toastError("Couldn't start the rescan", error);
    } finally {
      running.current = false;
    }
  }, [start, reset]);

  useEffect(
    () =>
      useScanStore.subscribe((next, previous) => {
        if (next.rescanRequests !== previous.rescanRequests) void rescan();
      }),
    [rescan],
  );

  // Covers failures of both the scan and the import.
  const error = state.phase === "error" ? state.error : null;
  useEffect(() => {
    if (error) toastError("The rescan failed", error);
  }, [error]);

  if (state.phase !== "review" || state.drafts.length === 0) return null;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !state.importing) reset();
      }}
    >
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-190">
        <DialogHeader>
          <DialogTitle>New projects found</DialogTitle>
          <DialogDescription>
            {pluralize(state.updated, "known project")} updated
            {state.missing > 0 ? `, ${String(state.missing)} marked missing` : ""}.
          </DialogDescription>
        </DialogHeader>
        <ReviewStep
          review={state}
          roots={roots}
          runImport={runImport}
          onDone={reset}
          onCancel={reset}
        />
      </DialogContent>
    </Dialog>
  );
}
