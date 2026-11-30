import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { ProjectUnavailableError, readActivity } from "@/core/activity/read";
import { projectViewSchema, DEFAULT_PROJECT_VIEW, type ProjectView } from "@/core/projects/view";
import { detectProject, scanFilters } from "@/core/scanning/pipeline";
import { README_NAMES } from "@/core/scanning/readme";
import { joinPath } from "@/core/paths";
import type { Project } from "@/core/types";
import { getDb } from "@/db";
import { listProjects, markMissing, relocateProject, saveRefreshedProject } from "@/db/projects";
import { getSetting, loadPreferences, setSetting, settingKeys } from "@/db/settings";
import { createActivityIO, withFolderErrors } from "@/lib/ipc/activityIO";
import { getGitVersion } from "@/lib/ipc/git";
import { readTextFile } from "@/lib/ipc/fs";
import { AppError } from "@/lib/ipc/errors";
import { inspectProject, type ProjectLocation } from "@/lib/ipc/project";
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

/** Runs detection, git and activity for the folder at `location`. */
async function readProject(project: Project, location: ProjectLocation) {
  const { ignorePatterns } = await loadPreferences(await getDb());
  const filters = scanFilters(undefined, ignorePatterns);
  const facts = await withFolderErrors(inspectProject(location.path, filters));
  const draft = await detectProject({ ...location, ...facts }, createScanIO());
  const gitInstalled = (await getGitVersion()) !== null;
  const activity = await readActivity(
    { ...project, ...location, ...facts },
    createActivityIO(gitInstalled, filters.skipDirs),
  );
  return { draft, activity };
}

/** Re-runs detection, git and activity for one project (SPEC-phase-1.md §6). */
async function refreshProject(project: Project): Promise<"refreshed" | "missing"> {
  const { rootId, path } = project;
  if (rootId === null) throw new Error("Its scan root was removed.");
  const db = await getDb();
  try {
    const { draft, activity } = await readProject(project, { rootId, path });
    await saveRefreshedProject(db, project.id, draft, activity, new Date().toISOString());
    return "refreshed";
  } catch (error) {
    if (error instanceof ProjectUnavailableError && error.reason === "missing") {
      await markMissing(db, project);
      return "missing";
    }
    throw error;
  }
}

/** Refreshes single projects; several can run at once, each with its own spinner. */
export function useRefreshProject() {
  const queryClient = useQueryClient();
  const [refreshing, setRefreshing] = useState<ReadonlySet<string>>(new Set());

  const start = (project: Project, { quiet = false } = {}) => {
    if (refreshing.has(project.id)) return;
    setRefreshing((current) => new Set([...current, project.id]));
    refreshProject(project)
      .then(
        (outcome) => {
          if (outcome === "missing") toast.warning(`The folder of ${project.name} is missing`);
          else if (!quiet) toast.success(`Refreshed ${project.name}`);
        },
        (error: unknown) => {
          toastError(`Couldn't refresh ${project.name}`, error);
        },
      )
      .then(() =>
        Promise.all([
          queryClient.invalidateQueries({ queryKey: queryKeys.projects.list }),
          queryClient.invalidateQueries({ queryKey: queryKeys.readme(project.path) }),
        ]),
      )
      .finally(() => {
        setRefreshing((current) => new Set([...current].filter((id) => id !== project.id)));
      })
      .catch((error: unknown) => {
        toastError("Couldn't update the project list", error);
      });
  };

  return { refreshing, start };
}

/** "Locate…": moves a project to the folder the user chose, keeping its id and metadata. */
export function useRelocateProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { project: Project; location: ProjectLocation }) => {
      const { project, location } = input;
      const { draft, activity } = await readProject(project, location);
      const now = new Date().toISOString();
      await relocateProject(await getDb(), project.id, draft, activity, now);
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.projects.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.scanRoots.list }),
      ]),
  });
}

/** Enough for any real README, and still quick to show. */
const README_MAX_BYTES = 256 * 1024;

/** The project's README, or null if it has none. */
export function useReadme(path: string, { enabled }: { enabled: boolean }) {
  return useQuery({
    queryKey: queryKeys.readme(path),
    enabled,
    queryFn: async () => {
      for (const name of README_NAMES) {
        try {
          const file = await readTextFile(joinPath(path, name), README_MAX_BYTES);
          return { name, content: file.content, truncated: file.truncated };
        } catch (error) {
          if (!(error instanceof AppError && error.code === "NOT_FOUND")) throw error;
        }
      }
      return null;
    },
  });
}
