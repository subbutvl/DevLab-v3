import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { detectProjects, scanFilters } from "@/core/scanning/pipeline";
import type { ProjectDraft } from "@/core/types";
import { getDb } from "@/db";
import { applyRescan, type ImportItem } from "@/db/projects";
import { markScanned, type ScanRootWithCount } from "@/db/scanRoots";
import { toAppError, type AppError } from "@/lib/ipc/errors";
import { cancelScan, onScanProgress, scanRoots, type ScanProgress } from "@/lib/ipc/scan";
import { createScanIO } from "@/lib/ipc/scanIO";
import { queryKeys } from "@/lib/queryKeys";
import { importReviewed } from "./api";

export type ScanImportState =
  | { phase: "idle"; cancelled: boolean }
  | { phase: "scanning"; progress: ScanProgress | null }
  | { phase: "detecting"; done: number; total: number }
  | {
      phase: "review";
      drafts: ProjectDraft[];
      updated: number;
      missing: number;
      importing: boolean;
    }
  | { phase: "error"; error: AppError };

const now = () => new Date().toISOString();

/**
 * Scan → detect → review → import (SPEC-phase-1.md §2 steps 3–5, §6). Known projects are
 * updated and missing ones flagged during the scan; only new folders go to review.
 *
 * Each run has an id; results of a run that is no longer current (cancelled, superseded or
 * unmounted) are ignored, which also keeps React StrictMode's double mount harmless.
 */
export function useScanImport() {
  const queryClient = useQueryClient();
  const [state, setState] = useState<ScanImportState>({ phase: "idle", cancelled: false });
  const current = useRef<string | null>(null);

  const stop = useCallback((reason: "user" | "unmount") => {
    const id = current.current;
    if (!id) return;
    if (reason === "unmount") current.current = null;
    void cancelScan(id).catch(() => undefined);
  }, []);

  useEffect(
    () => () => {
      stop("unmount");
    },
    [stop],
  );

  const start = useCallback(
    async (roots: readonly ScanRootWithCount[]) => {
      const id = crypto.randomUUID();
      current.current = id;
      const update = (next: ScanImportState) => {
        if (current.current === id) setState(next);
      };
      update({ phase: "scanning", progress: null });

      const unlisten = await onScanProgress((progress) => {
        if (progress.scanId === id) update({ phase: "scanning", progress });
      });
      try {
        const rootIds = roots.map((root) => root.id);
        const result = await scanRoots({
          scanId: id,
          rootIds,
          maxDepth: Math.max(...roots.map((root) => root.maxDepth)),
          ...scanFilters(),
        });
        if (result.cancelled) {
          update({ phase: "idle", cancelled: true });
          return;
        }

        update({ phase: "detecting", done: 0, total: result.candidates.length });
        const drafts = await detectProjects(result.candidates, createScanIO(), {
          onProgress: (done, total) => {
            update({ phase: "detecting", done, total });
          },
        });
        if (current.current !== id) return;

        const db = await getDb();
        const finishedAt = now();
        const summary = await applyRescan(db, drafts, rootIds, finishedAt);
        await markScanned(db, rootIds, finishedAt);
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: queryKeys.projects.all }),
          queryClient.invalidateQueries({ queryKey: queryKeys.scanRoots.list }),
        ]);
        update({
          phase: "review",
          drafts: summary.newDrafts,
          updated: summary.updated,
          missing: summary.missing,
          importing: false,
        });
      } catch (error) {
        update({ phase: "error", error: toAppError(error) });
      } finally {
        unlisten();
      }
    },
    [queryClient],
  );

  const cancel = useCallback(() => {
    stop("user");
  }, [stop]);

  /** Imports the reviewed items. Resolves to the number imported. */
  const runImport = useCallback(
    async (items: ImportItem[]): Promise<number> => {
      setState((s) => (s.phase === "review" ? { ...s, importing: true } : s));
      try {
        const count = await importReviewed(items);
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: queryKeys.projects.all }),
          queryClient.invalidateQueries({ queryKey: queryKeys.workspaces.list }),
          queryClient.invalidateQueries({ queryKey: queryKeys.scanRoots.list }),
        ]);
        return count;
      } catch (error) {
        setState({ phase: "error", error: toAppError(error) });
        throw error;
      }
    },
    [queryClient],
  );

  return { state, start, cancel, runImport };
}
