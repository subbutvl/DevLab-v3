import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useCallback, useRef } from "react";
import { resolveApp } from "@/core/apps";
import type { Project } from "@/core/types";
import { getDb } from "@/db";
import { markProjectOpened } from "@/db/projects";
import { usePreferences } from "@/features/preferences";
import {
  addCustomApp,
  launchEditor,
  launchTerminal,
  listApps,
  removeCustomApp,
  revealPath,
} from "@/lib/ipc/apps";
import { queryKeys } from "@/lib/queryKeys";
import { toastError } from "@/lib/utils/toast";

/** Checked at startup. Settings passes `checkAgain` to look again when it opens. */
export function useApps({ checkAgain = false } = {}) {
  return useQuery({
    queryKey: queryKeys.apps.list,
    queryFn: listApps,
    refetchOnMount: checkAgain ? "always" : true,
  });
}

export function useAddCustomApp() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: addCustomApp,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.apps.list }),
  });
}

export function useRemoveCustomApp() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: removeCustomApp,
    onError: (error) => {
      toastError("Couldn't remove the program", error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.apps.list }),
  });
}

/** Remembers when a project was opened: the command palette ranks recent ones higher. */
export function useMarkOpened(): (id: string) => void {
  const queryClient = useQueryClient();
  return useCallback(
    (id) => {
      const queryKey = queryKeys.projects.list;
      const now = new Date().toISOString();
      getDb()
        .then((db) => markProjectOpened(db, id, now))
        .then(async () => {
          queryClient.setQueryData<Project[]>(queryKey, (projects) =>
            projects?.map((project) =>
              project.id === id ? { ...project, lastOpenedAt: now } : project,
            ),
          );
          // A read that is running may have started before the change, and would undo it here.
          if (queryClient.isFetching({ queryKey, exact: true }) > 0) {
            await queryClient.invalidateQueries({ queryKey, exact: true });
          }
        })
        .catch((error: unknown) => {
          toastError("Couldn't remember that the project was opened", error);
        });
    },
    [queryClient],
  );
}

/** A project, or the library. */
export type LaunchTarget = Pick<Project, "id" | "name" | "path" | "editorId">;

/** A double click shouldn't open two windows. */
const REPEAT_MS = 1_000;

/**
 * Opens projects in the chosen or default apps. A failure links to the app settings.
 * `remember` is false for the library, which isn't in the list of projects.
 */
export function useLauncher({ remember = true } = {}) {
  const navigate = useNavigate();
  const apps = useApps();
  const { preferences } = usePreferences();
  const markProject = useMarkOpened();
  const markOpened = (id: string) => {
    if (remember) markProject(id);
  };
  const lastStart = useRef(new Map<string, number>());

  const editorFor = (project: LaunchTarget) =>
    resolveApp(apps.data ?? [], "editor", [project.editorId, preferences.defaultEditorId]);
  const terminal = resolveApp(apps.data ?? [], "terminal", [preferences.defaultTerminalId]);

  const run = (key: string, title: string, start: () => Promise<void>) => {
    const now = Date.now();
    if (now - (lastStart.current.get(key) ?? -Infinity) < REPEAT_MS) return;
    lastStart.current.set(key, now);
    start().catch((error: unknown) => {
      toastError(title, error, {
        label: "Open settings",
        onClick: () => void navigate({ to: "/settings/$section", params: { section: "apps" } }),
      });
    });
  };

  /** Throws what the user should know when there is no app to use. */
  const required = <T>(app: T | null, kind: string): T => {
    if (apps.error) throw apps.error;
    if (app === null) {
      throw new Error(
        apps.isPending ? `Still looking for ${kind}s. Try again.` : `No ${kind} was found.`,
      );
    }
    return app;
  };

  return {
    editorFor,
    terminal,
    /** `editorId` is used instead of the project's own or default editor. */
    openEditor: (project: LaunchTarget, editorId?: string) => {
      const app = editorFor(project);
      const label = apps.data?.find((item) => item.id === editorId)?.label ?? app?.label;
      const title = `Couldn't open ${project.name} in ${label ?? "an editor"}`;
      run(`editor:${project.id}:${editorId ?? ""}`, title, async () =>
        launchEditor(project.path, editorId ?? required(app, "editor").id).then(() => {
          markOpened(project.id);
        }),
      );
    },
    openTerminal: (project: LaunchTarget) => {
      const title = `Couldn't open ${project.name} in ${terminal?.label ?? "a terminal"}`;
      run(`terminal:${project.id}`, title, async () =>
        launchTerminal(project.path, required(terminal, "terminal").id).then(() => {
          markOpened(project.id);
        }),
      );
    },
    reveal: (project: Project) => {
      run(`reveal:${project.id}`, `Couldn't show the folder of ${project.name}`, () =>
        revealPath(project.path),
      );
    },
  };
}
