import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { readActivities } from "@/core/activity/read";
import { detectProjects, scanFilters } from "@/core/scanning/pipeline";
import type { ProjectDraft } from "@/core/types";
import { getDb } from "@/db";
import { applyRescan, type ImportItem } from "@/db/projects";
import { markScanned, type ScanRootWithCount } from "@/db/scanRoots";
import { loadPreferences } from "@/db/settings";
import { createActivityIO } from "@/lib/ipc/activityIO";
import { toAppError, type AppError } from "@/lib/ipc/errors";
import { pathsExist } from "@/lib/ipc/fs";
import { getGitVersion } from "@/lib/ipc/git";
import { cancelScan, onScanProgress, scanRoots, type ScanProgress } from "@/lib/ipc/scan";
import { createScanIO } from "@/lib/ipc/scanIO";
import { queryKeys } from "@/lib/queryKeys";
import { useRefreshStore } from "@/lib/stores/refresh";
import { useScanStore } from "@/lib/stores/scan";
import { importReviewed } from "./api";

export interface ScanReview {
  phase: "review";
  drafts: ProjectDraft[];
  updated: number;
  missing: number;
  importing: boolean;
}

export type ScanImportState =
  | { phase: "idle"; cancelled: boolean }
  | { phase: "scanning"; progress: ScanProgress | null }
  | { phase: "detecting" | "activity"; done: number; total: number }
  | ScanReview
  | { phase: "error"; error: AppError };

const IDLE: ScanImportState = { phase: "idle", cancelled: false };

const now = () => new Date().toISOString();

/** Adds git and activity to new projects, for the review and the import. */
async function withActivity(
  drafts: ProjectDraft[],
  skipDirs: string[],
  options: { onProgress: (done: number, total: number) => void; shouldStop: () => boolean },
): Promise<ProjectDraft[]> {
  if (drafts.length === 0) return drafts;
  const gitInstalled = (await getGitVersion()) !== null;
  const results = await readActivities(drafts, createActivityIO(gitInstalled, skipDirs), options);
  // A project that couldn't be read is still offered; the next refresh tries again.
  return results.map((result) =>
    result.kind === "read" ? { ...result.project, activity: result.activity } : result.project,
  );
}

/**
 * Scan → detect → review → import (SPEC-phase-1.md §2 steps 3–5, §6). Known projects are
 * updated and missing ones flagged during the scan; only new folders go to review.
 *
 * Each run has an id; results of a run that is no longer current (cancelled, superseded or
 * unmounted) are ignored, which also keeps React StrictMode's double mount harmless.
 * The run is also reported to the scan store, for the sidebar.
 */
export function useScanImport() {
  const queryClient = useQueryClient();
  const [state, setState] = useState<ScanImportState>(IDLE);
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

  /** Resolves to the final state, or null if this run is no longer current. */
  const start = useCallback(
    async (roots: readonly ScanRootWithCount[]): Promise<ScanImportState | null> => {
      const id = crypto.randomUUID();
      current.current = id;
      const isCurrent = () => current.current === id;
      const { report, finish } = useScanStore.getState();
      const update = (next: ScanImportState): ScanImportState | null => {
        if (!isCurrent()) return null;
        setState(next);
        return next;
      };

      let unlisten: (() => void) | undefined;
      update({ phase: "scanning", progress: null });
      report({ scanId: id, phase: "scanning", current: 1, total: roots.length });
      try {
        unlisten = await onScanProgress((progress) => {
          if (progress.scanId !== id || !isCurrent()) return;
          update({ phase: "scanning", progress });
          report({
            scanId: id,
            phase: "scanning",
            current: progress.rootIndex + 1,
            total: progress.rootCount,
          });
        });
        // Stopped while attaching the listener: there was no scan to cancel yet.
        if (!isCurrent()) return null;

        const db = await getDb();
        const filters = scanFilters(undefined, (await loadPreferences(db)).ignorePatterns);
        if (!isCurrent()) return null;
        const rootIds = roots.map((root) => root.id);
        const result = await scanRoots({
          scanId: id,
          roots: roots.map(({ id: rootId, maxDepth }) => ({ id: rootId, maxDepth })),
          ...filters,
        });
        if (result.cancelled) return update({ phase: "idle", cancelled: true });

        const total = result.candidates.length;
        update({ phase: "detecting", done: 0, total });
        const detected = await detectProjects(result.candidates, createScanIO(), {
          onProgress: (done) => {
            if (!isCurrent()) return;
            update({ phase: "detecting", done, total });
            report({
              scanId: id,
              phase: "detecting",
              current: Math.min(done + 1, total),
              total,
            });
          },
        });
        if (!isCurrent()) return null;

        const finishedAt = now();
        const summary = await applyRescan(db, detected, rootIds, finishedAt, pathsExist);
        await markScanned(db, rootIds, finishedAt);
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: queryKeys.projects.all }),
          queryClient.invalidateQueries({ queryKey: queryKeys.scanRoots.list }),
        ]);
        if (summary.updated > 0) useRefreshStore.getState().requestRefresh();

        const drafts = await withActivity(summary.newDrafts, filters.skipDirs, {
          onProgress: (done, count) => {
            if (!isCurrent()) return;
            update({ phase: "activity", done, total: count });
            report({
              scanId: id,
              phase: "activity",
              current: Math.min(done + 1, count),
              total: count,
            });
          },
          shouldStop: () => !isCurrent(),
        });
        return update({
          phase: "review",
          drafts,
          updated: summary.updated,
          missing: summary.missing,
          importing: false,
        });
      } catch (error) {
        return update({ phase: "error", error: toAppError(error) });
      } finally {
        unlisten?.();
        finish(id);
      }
    },
    [queryClient],
  );

  const cancel = useCallback(() => {
    stop("user");
  }, [stop]);

  const reset = useCallback(() => {
    setState(IDLE);
  }, []);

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

  return { state, start, cancel, reset, runImport };
}
