import { useBlocker } from "@tanstack/react-router";
import { useEffect } from "react";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { setUnsavedFile } from "@/lib/ipc/files";
import { useDraftStore } from "@/lib/stores/draft";
import { toastError } from "@/lib/utils/toast";
import { useSaveDraft } from "./useSaveDraft";

/** Whether the next page still shows the file with unsaved changes. */
function staysOnDraft(pathname: string, search: object): boolean {
  const { draft } = useDraftStore.getState();
  return (
    draft === null ||
    (pathname === `/projects/${draft.projectId}` && "file" in search && search.file === draft.file)
  );
}

/**
 * Asks before leaving a file with unsaved changes. Mounted once in the app shell. Rust asks
 * before the window closes (src-tauri/src/unsaved.rs), so it has to know about them.
 */
export function UnsavedGuard() {
  const file = useDraftStore((state) => state.draft?.file ?? null);
  const setDraft = useDraftStore((state) => state.setDraft);
  const { save, isSaving } = useSaveDraft();
  const blocker = useBlocker({
    shouldBlockFn: ({ next }) => !staysOnDraft(next.pathname, next.search),
    enableBeforeUnload: () => useDraftStore.getState().draft !== null, // a page reload
    withResolver: true,
  });

  useEffect(() => {
    setUnsavedFile(file).catch((error: unknown) => {
      toastError("DevLab may not ask before closing with unsaved changes", error);
    });
  }, [file]);

  if (blocker.status !== "blocked") return null;
  const { proceed, reset } = blocker;

  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !isSaving) reset();
      }}
    >
      <AlertDialogContent className="sm:max-w-105">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-title">Save your changes?</AlertDialogTitle>
          <AlertDialogDescription className="text-small">
            <span className="font-mono break-all text-foreground">{file}</span> has unsaved changes.
            They are lost if you discard them.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <Button variant="outline" disabled={isSaving} onClick={reset}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={isSaving}
            onClick={() => {
              setDraft(null);
              proceed();
            }}
          >
            Discard changes
          </Button>
          <Button
            disabled={isSaving}
            onClick={() => {
              // If saving fails, stay on the file: the reason is shown there.
              void save().then((saved) => {
                if (saved) proceed();
                else reset();
              });
            }}
          >
            Save
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
