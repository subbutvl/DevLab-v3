import { useMutation, useQueryClient } from "@tanstack/react-query";
import { withoutTag, withTag } from "@/core/tags";
import type { Project } from "@/core/types";
import { getDb } from "@/db";
import {
  addProjectTag,
  moveProjects,
  removeProjects,
  removeProjectTag,
  setProjectEditor,
  setProjectFlag,
  setProjectNotes,
  type ProjectFlag,
} from "@/db/projects";
import { queryKeys } from "@/lib/queryKeys";
import { toastError, type ToastAction } from "@/lib/utils/toast";

const EDIT_KEY = ["projects", "edit"] as const;

interface EditOptions<TInput> {
  save: (input: TInput) => Promise<unknown>;
  apply: (projects: Project[], input: TInput) => Project[];
  errorTitle: string;
  errorAction?: (input: TInput) => ToastAction;
  /** It changes how many projects workspaces and scan roots have. */
  changesCounts?: boolean;
}

/**
 * Changes the cached list right away, saves, and rolls back on failure. Saves run one at a
 * time, in the order they were made. The list is read again only after the last one:
 * earlier, it would undo edits that aren't saved yet.
 */
function useEditProjects<TInput>(options: EditOptions<TInput>) {
  const queryClient = useQueryClient();
  const queryKey = queryKeys.projects.list;
  /** Includes the edit that asks. */
  const isLastEdit = () => queryClient.isMutating({ mutationKey: EDIT_KEY }) === 1;
  return useMutation({
    mutationKey: EDIT_KEY,
    scope: { id: "edit-projects" },
    mutationFn: options.save,
    onMutate: async (input: TInput) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<Project[]>(queryKey);
      if (previous) queryClient.setQueryData(queryKey, options.apply(previous, input));
      return { previous };
    },
    onError: (error, input, context) => {
      if (isLastEdit() && context?.previous) queryClient.setQueryData(queryKey, context.previous);
      toastError(options.errorTitle, error, options.errorAction?.(input));
    },
    onSettled: () => {
      const keys = [
        ...(isLastEdit() ? [queryKeys.projects.all] : []),
        ...(options.changesCounts ? [queryKeys.workspaces.list, queryKeys.scanRoots.list] : []),
      ];
      return Promise.all(keys.map((key) => queryClient.invalidateQueries({ queryKey: key })));
    },
  });
}

/** Applies `change` to the projects with these ids. */
function changeProjects(
  projects: Project[],
  ids: readonly string[],
  change: (project: Project) => Partial<Project>,
): Project[] {
  const changed = new Set(ids);
  return projects.map((project) =>
    changed.has(project.id) ? { ...project, ...change(project) } : project,
  );
}

export function useMoveProjects() {
  return useEditProjects<{ ids: string[]; workspaceId: string }>({
    save: async ({ ids, workspaceId }) => moveProjects(await getDb(), ids, workspaceId),
    apply: (projects, { ids, workspaceId }) =>
      changeProjects(projects, ids, () => ({ workspaceId })),
    errorTitle: "Couldn't move the projects",
    changesCounts: true,
  });
}

export function useRemoveProjects() {
  return useEditProjects<{ ids: string[] }>({
    save: async ({ ids }) => removeProjects(await getDb(), ids),
    apply: (projects, { ids }) => {
      const removed = new Set(ids);
      return projects.filter((project) => !removed.has(project.id));
    },
    errorTitle: "Couldn't remove the projects",
    changesCounts: true,
  });
}

/** Remembers the editor chosen with "Open with…". */
export function useSetProjectEditor() {
  return useEditProjects<{ id: string; editorId: string | null }>({
    save: async ({ id, editorId }) => setProjectEditor(await getDb(), id, editorId),
    apply: (projects, { id, editorId }) => changeProjects(projects, [id], () => ({ editorId })),
    errorTitle: "Couldn't remember the editor",
  });
}

/** Favorites and pins. */
export function useSetProjectFlag() {
  return useEditProjects<{ ids: string[]; flag: ProjectFlag; value: boolean }>({
    save: async ({ ids, flag, value }) => setProjectFlag(await getDb(), ids, flag, value),
    apply: (projects, { ids, flag, value }) =>
      changeProjects(projects, ids, () => ({ [flag]: value })),
    errorTitle: "Couldn't save the change",
  });
}

export function useAddTag() {
  return useEditProjects<{ ids: string[]; tag: string }>({
    save: async ({ ids, tag }) => addProjectTag(await getDb(), ids, tag),
    apply: (projects, { ids, tag }) =>
      changeProjects(projects, ids, ({ tags }) => ({ tags: withTag(tags, tag) })),
    errorTitle: "Couldn't add the tag",
  });
}

export function useRemoveTag() {
  return useEditProjects<{ id: string; tag: string }>({
    save: async ({ id, tag }) => removeProjectTag(await getDb(), id, tag),
    apply: (projects, { id, tag }) =>
      changeProjects(projects, [id], ({ tags }) => ({ tags: withoutTag(tags, tag) })),
    errorTitle: "Couldn't remove the tag",
  });
}

export function useSaveNotes() {
  return useEditProjects<{ id: string; notes: string }>({
    save: async ({ id, notes }) => setProjectNotes(await getDb(), id, notes),
    apply: (projects, { id, notes }) => changeProjects(projects, [id], () => ({ notes })),
    errorTitle: "Couldn't save the notes",
    // The editor may be closed already, so this can be the only copy.
    errorAction: ({ notes }) => ({
      label: "Copy notes",
      onClick: () => {
        navigator.clipboard.writeText(notes).catch((error: unknown) => {
          toastError("Couldn't copy the notes", error);
        });
      },
    }),
  });
}
