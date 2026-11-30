import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { scanFilters } from "@/core/scanning/pipeline";
import { useActivitySettings } from "@/features/activity";
import { usePreferences } from "@/features/preferences";
import { onProjectChanged, startWatching, stopWatching } from "@/lib/ipc/desktop";
import { queryKeys } from "@/lib/queryKeys";
import { toastError } from "@/lib/utils/toast";

/** One start or stop at a time, in order. Otherwise, a slow one could undo a later one. */
let queue: Promise<unknown> = Promise.resolve();

function enqueue(action: () => Promise<void>): Promise<void> {
  const next = queue.then(action);
  queue = next.catch(() => undefined);
  return next;
}

/**
 * Refreshes the open project when something in it changes, if "Refresh in the background"
 * is on. `path` is null if its folder can't be read. If watching fails, the refresh on focus
 * still works.
 */
export function useWatchProject(path: string | null, onChanged: () => void): void {
  const queryClient = useQueryClient();
  const { query: activity } = useActivitySettings();
  const { query: preferences } = usePreferences();
  const enabled = activity.data?.backgroundRefresh === true;
  // Stays the same object while its content does (TanStack Query).
  const patterns = preferences.data?.ignorePatterns;
  const changed = useRef(onChanged);
  useEffect(() => {
    changed.current = onChanged;
  });

  useEffect(() => {
    if (path === null || !enabled || !patterns) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    const { skipDirs } = scanFilters(undefined, patterns);

    enqueue(async () => {
      if (disposed) return;
      unlisten = await onProjectChanged((project) => {
        if (disposed || project !== path) return;
        changed.current();
        for (const queryKey of [
          queryKeys.files.project(path),
          queryKeys.git.repo(path),
          queryKeys.readme(path),
        ]) {
          void queryClient.invalidateQueries({ queryKey });
        }
      });
      await startWatching(path, skipDirs);
    }).catch((error: unknown) => {
      toastError("Changes in this project aren't noticed automatically", error);
    });

    return () => {
      disposed = true;
      enqueue(async () => {
        unlisten?.();
        await stopWatching(path);
      }).catch((error: unknown) => {
        toastError("Couldn't stop watching the project", error);
      });
    };
  }, [path, enabled, patterns, queryClient]);
}
