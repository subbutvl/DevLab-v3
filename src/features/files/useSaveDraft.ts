import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AppError } from "@/lib/ipc/errors";
import { saveFile, type OpenedFile } from "@/lib/ipc/files";
import { queryKeys } from "@/lib/queryKeys";
import { useDraftStore, type Draft } from "@/lib/stores/draft";
import { toastError } from "@/lib/utils/toast";

const SAVE_KEY = ["files", "save"] as const;

interface SaveInput {
  draft: Draft;
  /** Replaces what is on disk. Only after the user confirmed that. */
  overwrite: boolean;
}

/** Saves the draft. What was typed in the meantime stays unsaved. */
export function useSaveDraft() {
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationKey: SAVE_KEY,
    mutationFn: ({ draft, overwrite }: SaveInput) =>
      saveFile(draft.projectPath, draft.file, draft.text, overwrite ? null : draft.version),
    onSuccess: async (saved, { draft, overwrite }) => {
      const { projectPath, file, text } = draft;
      const queryKey = queryKeys.files.file(projectPath, file);
      // A read that started before the save would bring the old text back.
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<OpenedFile>(queryKey, {
        content: { kind: "text", text, version: saved.version, locked: null },
        sizeBytes: saved.sizeBytes,
        modifiedAt: saved.modifiedAt,
      });

      const { draft: current, setDraft } = useDraftStore.getState();
      if (current?.projectId === draft.projectId && current.file === file) {
        setDraft(
          current.text === text ? null : { ...current, baseText: text, version: saved.version },
        );
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.readme(projectPath) });
      if (overwrite) {
        // It may have been created again.
        void queryClient.invalidateQueries({ queryKey: queryKeys.files.folders(projectPath) });
      }
    },
    onError: (error, { draft }) => {
      if (error instanceof AppError && error.code === "CONFLICT") {
        // Reads the file again. The editor then says what happened and what can be done.
        void queryClient.invalidateQueries({
          queryKey: queryKeys.files.file(draft.projectPath, draft.file),
        });
      } else toastError(`Couldn't save ${draft.file}`, error);
    },
  });

  /** Resolves to whether everything is saved. */
  const save = async ({ overwrite = false } = {}): Promise<boolean> => {
    const { draft } = useDraftStore.getState();
    if (!draft) return true;
    // Two saves at once would compare with the same version, so the second one would fail.
    if (queryClient.isMutating({ mutationKey: SAVE_KEY }) > 0) return false;
    try {
      await mutation.mutateAsync({ draft, overwrite });
    } catch {
      return false; // already shown
    }
    return useDraftStore.getState().draft === null;
  };

  return { save, isSaving: mutation.isPending };
}
