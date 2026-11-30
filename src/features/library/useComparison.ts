import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { compareContext } from "@/core/context/compare";
import type { ContextFile } from "@/core/context/find";
import { openFile } from "@/lib/ipc/files";
import { queryKeys } from "@/lib/queryKeys";

/** Longer than this, and the page would feel slow. */
const MAX_WORK_MS = 12;
/** How often the progress is updated. */
const PROGRESS_STEP = 25;

/** Lets the page draw and react from time to time, and stops when it's cancelled. */
function createCheckpoint(signal: AbortSignal): () => Promise<void> {
  let last = performance.now();
  return async () => {
    signal.throwIfAborted();
    if (performance.now() - last < MAX_WORK_MS) return;
    await new Promise((resolve) => {
      setTimeout(resolve);
    });
    last = performance.now();
    signal.throwIfAborted();
  };
}

/**
 * Compares the files that were found at `foundAt`. A new search compares them again. The
 * contents only stay in memory while this runs, and leaving the page stops it.
 */
export function useComparison(files: readonly ContextFile[], foundAt: number) {
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const query = useQuery({
    queryKey: queryKeys.context.compared(foundAt),
    queryFn: ({ signal }) =>
      compareContext(files, {
        read: async (file) => {
          const { content } = await openFile(file.project.path, file.path);
          return content.kind === "text" ? content.text : null;
        },
        onProgress: (done, total) => {
          if (done % PROGRESS_STEP === 0 || done === total) setProgress({ done, total });
        },
        checkpoint: createCheckpoint(signal),
      }),
    staleTime: Infinity,
  });
  return { query, progress };
}
