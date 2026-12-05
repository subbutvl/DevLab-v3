import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import {
  cleanupOutcome,
  cleanupRequest,
  reviewCleanup,
  type CleanupOutcome,
  type CleanupReview,
  type ReviewedFolder,
} from "@/core/health/cleanup";
import type { Project } from "@/core/types";
import {
  cancelMeasure,
  checkCleanup,
  cleanFolders,
  onCleanProgress,
  type CleanProgress,
  type ProjectFolders,
} from "@/lib/ipc/health";
import { toastError } from "@/lib/utils/toast";

type Folder = ReviewedFolder<Project>;

/** Checking and moving build folders (SPEC-phase-7.md §5), with progress and Cancel. */
export function useCleanup() {
  const [progress, setProgress] = useState<CleanProgress | null>(null);
  const [cleanId, setCleanId] = useState<string | null>(null);

  const run = async (
    folders: readonly Folder[],
    send: typeof checkCleanup,
  ): Promise<ProjectFolders[]> => {
    const id = crypto.randomUUID();
    setCleanId(id);
    setProgress(null);
    const unlisten = await onCleanProgress((event) => {
      if (event.cleanId === id) setProgress(event);
    });
    try {
      return await send({ cleanId: id, projects: cleanupRequest(folders) });
    } finally {
      unlisten();
      setCleanId(null);
      setProgress(null);
    }
  };

  const check = useMutation({
    mutationFn: async (folders: readonly Folder[]): Promise<CleanupReview<Project>> =>
      reviewCleanup(folders, await run(folders, checkCleanup)),
    onError: (error) => {
      toastError("Couldn't check the build folders", error);
    },
  });

  const clean = useMutation({
    mutationFn: async (
      folders: readonly (Folder & { bytes: number })[],
    ): Promise<CleanupOutcome<Project>> =>
      cleanupOutcome(folders, await run(folders, cleanFolders)),
    onError: (error) => {
      toastError("Couldn't clean up the build folders", error);
    },
  });

  const cancel = () => {
    if (cleanId === null) return;
    cancelMeasure(cleanId).catch((error: unknown) => {
      toastError("Couldn't cancel", error);
    });
  };

  return { check, clean, progress, cancel };
}
