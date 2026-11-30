import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { ProjectUnavailableError, readActivity } from "@/core/activity/read";
import { projectViewSchema, DEFAULT_PROJECT_VIEW, type ProjectView } from "@/core/projects/view";
import { detectProject, scanFilters } from "@/core/scanning/pipeline";
import type { Project } from "@/core/types";
import { getDb } from "@/db";
import {
  listProjects,
  markMissing,
  moveProjects,
  removeProjects,
  saveRefreshedProject,
  setProjectEditor,
} from "@/db/projects";
import { getSetting, loadPreferences, setSetting, settingKeys } from "@/db/settings";
import { createActivityIO, withFolderErrors } from "@/lib/ipc/activityIO";
import { getGitVersion } from "@/lib/ipc/git";
import { inspectProject } from "@/lib/ipc/project";
import { createScanIO } from "@/lib/ipc/scanIO";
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

/** Re-runs detection, git and activity for one project (SPEC-phase-1.md §6). */
async function refreshProject(project: Project): Promise<"refreshed" | "missing"> {
  if (project.rootId === null) throw new Error("Its scan root was removed.");
  const db = await getDb();
  try {
    const filters = scanFilters(undefined, (await loadPreferences(db)).ignorePatterns);
    const facts = await withFolderErrors(inspectProject(project.path, filters));
    const draft = await detectProject(
      { rootId: project.rootId, path: project.path, ...facts },
      createScanIO(),
    );
    const gitInstalled = (await getGitVersion()) !== null;
    const activity = await readActivity(
      { ...project, ...facts },
      createActivityIO(gitInstalled, filters.skipDirs),
    );
    await saveRefreshedProject(db, project.id, draft, activity, new Date().toISOString());
    return "refreshed";
  } catch (error) {
    if (error instanceof ProjectUnavailableError && error.reason === "missing") {
      await markMissing(db, project.id);
      return "missing";
    }
    throw error;
  }
}

/** Refreshes single projects; several can run at once, each with its own spinner. */
export function useRefreshProject() {
  const queryClient = useQueryClient();
  const [refreshing, setRefreshing] = useState<ReadonlySet<string>>(new Set());

  const start = (project: Project) => {
    if (refreshing.has(project.id)) return;
    setRefreshing((current) => new Set([...current, project.id]));
    refreshProject(project)
      .then(
        (outcome) => {
          if (outcome === "missing") toast.warning(`The folder of ${project.name} is missing`);
          else toast.success(`Refreshed ${project.name}`);
        },
        (error: unknown) => {
          toastError(`Couldn't refresh ${project.name}`, error);
        },
      )
      .then(() => queryClient.invalidateQueries({ queryKey: queryKeys.projects.list }))
      .finally(() => {
        setRefreshing((current) => new Set([...current].filter((id) => id !== project.id)));
      })
      .catch((error: unknown) => {
        toastError("Couldn't update the project list", error);
      });
  };

  return { refreshing, start };
}

/** Remembers the editor chosen with "Open with…". */
export function useSetProjectEditor() {
  return useOptimisticProjects<{ id: string; editorId: string | null }>({
    save: async ({ id, editorId }) => setProjectEditor(await getDb(), id, editorId),
    apply: (projects, { id, editorId }) =>
      projects.map((project) => (project.id === id ? { ...project, editorId } : project)),
    errorTitle: "Couldn't remember the editor",
  });
}
