import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { ALL_PROJECTS } from "@/core/projects/view";
import { getDb } from "@/db";
import { listProjectNames } from "@/db/projects";
import { getSetting, setSetting, settingKeys } from "@/db/settings";
import {
  createWorkspace,
  deleteWorkspace,
  ensureDefaultWorkspace,
  listWorkspaces,
  reorderWorkspaces,
  updateWorkspace,
  type WorkspaceInput,
  type WorkspaceWithCount,
} from "@/db/workspaces";
import { queryKeys } from "@/lib/queryKeys";
import { toastError } from "@/lib/utils/toast";

const now = () => new Date().toISOString();

/** All workspaces in order. Creates "Personal" on first use. */
export function useWorkspaces() {
  return useQuery({
    queryKey: queryKeys.workspaces.list,
    queryFn: async () => {
      const db = await getDb();
      await ensureDefaultWorkspace(db, now());
      return listWorkspaces(db);
    },
  });
}

/**
 * The remembered workspace selection: ALL_PROJECTS or a workspace id. An id that no
 * longer exists counts as ALL_PROJECTS.
 */
export function useActiveWorkspace() {
  const queryClient = useQueryClient();
  const queryKey = queryKeys.settings.activeWorkspace;
  const workspaces = useWorkspaces();
  const stored = useQuery({
    queryKey,
    queryFn: async () =>
      getSetting(await getDb(), settingKeys.activeWorkspace, z.string(), ALL_PROJECTS),
  });

  const save = useMutation({
    scope: { id: "active-workspace" }, // saves run in click order
    mutationFn: async (id: string) => setSetting(await getDb(), settingKeys.activeWorkspace, id),
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData(queryKey, id);
    },
    onError: (error) => {
      toastError("Couldn't save the selected workspace", error);
    },
  });

  const workspace = workspaces.data?.find((item) => item.id === stored.data) ?? null;
  return {
    active: workspace?.id ?? ALL_PROJECTS,
    workspace,
    isPending: workspaces.isPending || stored.isPending,
    setActive: (id: string) => {
      save.mutate(id);
    },
  };
}

function useRefreshWorkspaces() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.workspaces.list }),
      queryClient.invalidateQueries({ queryKey: queryKeys.projects.all }),
    ]);
}

/** Creates a workspace, or updates the one with `id`. */
export function useSaveWorkspace() {
  const refresh = useRefreshWorkspaces();
  return useMutation({
    mutationFn: async ({ id, input }: { id: string | null; input: WorkspaceInput }) => {
      const db = await getDb();
      if (id === null) await createWorkspace(db, input, now());
      else await updateWorkspace(db, id, input);
    },
    onSuccess: refresh,
  });
}

export function useDeleteWorkspace() {
  const refresh = useRefreshWorkspaces();
  return useMutation({
    mutationFn: async ({ id, targetId }: { id: string; targetId: string | null }) =>
      deleteWorkspace(await getDb(), id, targetId),
    onSettled: refresh,
  });
}

/** Applies a new order right away and rolls back if saving fails. */
export function useReorderWorkspaces() {
  const queryClient = useQueryClient();
  const queryKey = queryKeys.workspaces.list;
  return useMutation({
    scope: { id: "reorder-workspaces" },
    mutationFn: async (ordered: WorkspaceWithCount[]) =>
      reorderWorkspaces(
        await getDb(),
        ordered.map((workspace) => workspace.id),
      ),
    onMutate: async (ordered) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<WorkspaceWithCount[]>(queryKey);
      queryClient.setQueryData(queryKey, ordered);
      return { previous };
    },
    onError: (error, _ordered, context) => {
      if (context?.previous) queryClient.setQueryData(queryKey, context.previous);
      toastError("Couldn't save the workspace order", error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });
}

/** Names of a workspace's projects, for the delete confirmation. */
export function useWorkspaceProjectNames(workspaceId: string) {
  return useQuery({
    queryKey: queryKeys.projects.namesIn(workspaceId),
    queryFn: async () => listProjectNames(await getDb(), workspaceId),
    staleTime: 0,
  });
}
