import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { projectViewSchema, DEFAULT_PROJECT_VIEW, type ProjectView } from "@/core/projects/view";
import type { Project } from "@/core/types";
import { getDb } from "@/db";
import { listProjects, moveProjects, removeProjects } from "@/db/projects";
import { getSetting, setSetting, settingKeys } from "@/db/settings";
import { queryKeys } from "@/lib/queryKeys";
import { toastError } from "@/lib/utils/toast";

export function useProjects() {
  return useQuery({
    queryKey: queryKeys.projects.list,
    queryFn: async () => listProjects(await getDb()),
  });
}

/** Sort, columns and filters saved for one scope ("all" or a workspace id). */
export function useProjectView(scope: string) {
  const queryClient = useQueryClient();
  const queryKey = queryKeys.settings.projectView(scope);
  const query = useQuery({
    queryKey,
    queryFn: async () =>
      getSetting(
        await getDb(),
        settingKeys.projectView(scope),
        projectViewSchema,
        DEFAULT_PROJECT_VIEW,
      ),
  });

  const save = useMutation({
    scope: { id: `project-view-${scope}` }, // saves run in the order they were made
    mutationFn: async (view: ProjectView) =>
      setSetting(await getDb(), settingKeys.projectView(scope), view),
    onError: (error) => {
      toastError("Couldn't save the view", error);
      void queryClient.invalidateQueries({ queryKey });
    },
  });

  return {
    query,
    /** Applies right away, then saves. */
    update: (changes: Partial<ProjectView>) => {
      const current = queryClient.getQueryData<ProjectView>(queryKey);
      if (!current) return; // still loading: don't overwrite the saved view with defaults
      const next = { ...current, ...changes };
      // A read that is still running would bring the old view back.
      void queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData(queryKey, next);
      save.mutate(next);
    },
  };
}

/** Changes the cached list right away, rolls back on failure, then refreshes counts. */
function useOptimisticProjects<TInput>(options: {
  save: (input: TInput) => Promise<unknown>;
  apply: (projects: Project[], input: TInput) => Project[];
  errorTitle: string;
}) {
  const queryClient = useQueryClient();
  const queryKey = queryKeys.projects.list;
  return useMutation({
    mutationFn: options.save,
    onMutate: async (input: TInput) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<Project[]>(queryKey);
      if (previous) queryClient.setQueryData(queryKey, options.apply(previous, input));
      return { previous };
    },
    onError: (error, _input, context) => {
      if (context?.previous) queryClient.setQueryData(queryKey, context.previous);
      toastError(options.errorTitle, error);
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.projects.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.workspaces.list }),
        queryClient.invalidateQueries({ queryKey: queryKeys.scanRoots.list }),
      ]),
  });
}

export function useMoveProjects() {
  return useOptimisticProjects<{ ids: string[]; workspaceId: string }>({
    save: async ({ ids, workspaceId }) => moveProjects(await getDb(), ids, workspaceId),
    apply: (projects, { ids, workspaceId }) => {
      const moved = new Set(ids);
      return projects.map((project) =>
        moved.has(project.id) ? { ...project, workspaceId } : project,
      );
    },
    errorTitle: "Couldn't move the projects",
  });
}

export function useRemoveProjects() {
  return useOptimisticProjects<{ ids: string[] }>({
    save: async ({ ids }) => removeProjects(await getDb(), ids),
    apply: (projects, { ids }) => {
      const removed = new Set(ids);
      return projects.filter((project) => !removed.has(project.id));
    },
    errorTitle: "Couldn't remove the projects",
  });
}
