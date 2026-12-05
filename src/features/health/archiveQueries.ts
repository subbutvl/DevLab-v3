import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { Project } from "@/core/types";
import { getDb } from "@/db";
import { archiveProject, unarchiveProject } from "@/db/projects";
import {
  checkArchive,
  chooseArchiveFolder,
  getArchiveFolder,
  onArchiveProgress,
  runArchive,
  type ArchiveKind,
  type ArchivePlan,
  type ArchiveProgress,
  type ArchiveRequest,
} from "@/lib/ipc/archive";
import { cancelMeasure } from "@/lib/ipc/health";
import { queryKeys } from "@/lib/queryKeys";
import { toastError } from "@/lib/utils/toast";

/** The archive folder, kept by Rust. */
export function useArchiveFolder() {
  const queryClient = useQueryClient();
  const folder = useQuery({ queryKey: queryKeys.health.archiveFolder, queryFn: getArchiveFolder });
  const choose = useMutation({
    mutationFn: chooseArchiveFolder,
    onSuccess: (chosen) => {
      if (chosen !== null) queryClient.setQueryData(queryKeys.health.archiveFolder, chosen);
    },
    onError: (error) => {
      toastError("Couldn't use that folder", error);
    },
  });
  return { folder, choose };
}

export function archiveRequest(
  project: Project,
  kind: ArchiveKind,
  includeBuildFolders: boolean,
): ArchiveRequest {
  return {
    path: project.path,
    kind,
    artifacts: project.artifacts.map((artifact) => artifact.path),
    includeBuildFolders,
  };
}

/** Marking, moving or zipping a project (SPEC-phase-7.md §8), and unarchiving it. */
export function useArchive() {
  const queryClient = useQueryClient();
  const [progress, setProgress] = useState<ArchiveProgress | null>(null);
  const [archiveId, setArchiveId] = useState<string | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.projects.all });

  const mark = useMutation({
    mutationFn: async (project: Project) => {
      await archiveProject(await getDb(), project, { kind: "marked" }, new Date().toISOString());
    },
    onSettled: refresh,
    onError: (error) => {
      toastError("Couldn't mark the project as archived", error);
    },
  });

  const check = useMutation({
    mutationFn: (request: ArchiveRequest): Promise<ArchivePlan> => checkArchive(request),
  });

  const run = useMutation({
    mutationFn: async ({ project, request, plan }: RunInput) => {
      const id = crypto.randomUUID();
      setArchiveId(id);
      setProgress(null);
      const unlisten = await onArchiveProgress((event) => {
        if (event.archiveId === id) setProgress(event);
      });
      try {
        const done = await runArchive(id, request, plan.destination);
        const now = new Date().toISOString();
        await archiveProject(
          await getDb(),
          project,
          plan.kind === "move"
            ? { kind: "moved", newPath: done.path, rootId: done.rootId }
            : { kind: "zipped", zipPath: done.path },
          now,
        );
        return done;
      } finally {
        unlisten();
        setArchiveId(null);
        setProgress(null);
      }
    },
    onSettled: refresh,
  });

  const unarchive = useMutation({
    mutationFn: async (project: Project) => {
      await unarchiveProject(await getDb(), project.id);
    },
    onSettled: refresh,
    onError: (error) => {
      toastError("Couldn't unarchive the project", error);
    },
  });

  const cancel = () => {
    if (archiveId === null) return;
    cancelMeasure(archiveId).catch((error: unknown) => {
      toastError("Couldn't cancel", error);
    });
  };

  return { mark, check, run, unarchive, progress, cancel };
}

interface RunInput {
  project: Project;
  request: ArchiveRequest;
  plan: ArchivePlan;
}
