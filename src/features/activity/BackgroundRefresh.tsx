import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { onWindowFocus } from "@/lib/ipc/window";
import { queryKeys } from "@/lib/queryKeys";
import { useRefreshStore } from "@/lib/stores/refresh";
import { useScanStore } from "@/lib/stores/scan";
import { toastError } from "@/lib/utils/toast";
import { fetchActivitySettings, refreshAll } from "./api";
import { MIN_INTERVAL_MS, refreshClock } from "./refreshClock";

/**
 * Keeps git and activity up to date (SPEC-phase-1.md §6): on start and when the window
 * regains focus, if that's turned on, and whenever `requestRefresh()` is called. Mounted
 * once in the app shell.
 */
export function BackgroundRefresh() {
  const queryClient = useQueryClient();

  useEffect(() => {
    let disposed = false;
    let running = false;
    /** A request came in during a refresh, which may already have passed its project. */
    let runAgain = false;

    const run = async () => {
      if (running) {
        runAgain = true;
        return;
      }
      running = true;
      const { setProgress } = useRefreshStore.getState();
      try {
        do {
          runAgain = false;
          refreshClock.lastStart = Date.now();
          const problem = await refreshAll({
            onProgress: (done, total) => {
              if (!disposed) setProgress({ done, total });
            },
            shouldStop: () => disposed,
          });
          if (problem) toastError("Some projects couldn't be refreshed", new Error(problem));
          await queryClient.invalidateQueries({ queryKey: queryKeys.projects.list });
          // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- set by other calls meanwhile
        } while (runAgain && !disposed);
      } catch (error) {
        toastError("Couldn't refresh the projects", error);
      } finally {
        running = false;
        setProgress(null);
      }
    };

    const runIfDue = async () => {
      const isDue = () =>
        !disposed &&
        !running &&
        Date.now() - refreshClock.lastStart >= MIN_INTERVAL_MS &&
        useScanStore.getState().activity === null; // a scan asks for a refresh when it ends
      if (!isDue()) return;
      try {
        const { backgroundRefresh } = await fetchActivitySettings();
        if (backgroundRefresh && isDue()) await run(); // focus can fire twice
      } catch (error) {
        toastError("Couldn't refresh the projects", error);
      }
    };

    void runIfDue();

    let unlisten: (() => void) | undefined;
    onWindowFocus(() => void runIfDue()).then(
      (stop) => {
        if (disposed) stop();
        else unlisten = stop;
      },
      (error: unknown) => {
        toastError("Automatic refresh isn't available", error);
      },
    );
    const unsubscribe = useRefreshStore.subscribe((next, previous) => {
      if (next.requests !== previous.requests) void run();
    });

    return () => {
      disposed = true;
      if (running) refreshClock.lastStart = -Infinity; // it stops early, so it doesn't count
      unlisten?.();
      unsubscribe();
    };
  }, [queryClient]);

  return null;
}
