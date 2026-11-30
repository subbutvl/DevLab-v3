import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { AffectedList } from "@/components/common/AffectedList";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { EntryRow } from "@/core/files/tree";
import { getContents, type FolderContents } from "@/lib/ipc/files";
import { queryKeys } from "@/lib/queryKeys";
import { pluralize } from "@/lib/utils/format";
import { TRASH_NAME } from "@/lib/utils/platform";

export interface TrashDialogProps {
  projectPath: string;
  row: EntryRow;
  /** Its error is shown in the dialog. */
  onConfirm: () => Promise<void>;
  onClose: () => void;
}

function describe({ files, folders, more }: FolderContents): string {
  const parts = [pluralize(files, "file"), pluralize(folders, "folder")];
  return `It contains ${more ? "more than " : ""}${parts.join(" and ")}, including hidden and ignored ones.`;
}

/** Says exactly what goes to the trash. Mount it to open it. */
export function TrashDialog({ projectPath, row, onConfirm, onClose }: TrashDialogProps) {
  const isFolder = row.kind === "folder";
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const contents = useQuery({
    queryKey: queryKeys.files.contents(projectPath, row.path),
    queryFn: () => getContents(projectPath, row.path),
    enabled: isFolder,
    staleTime: 0,
    gcTime: 0,
  });
  const ready = !isFolder || contents.isSuccess;

  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <AlertDialogContent className="sm:max-w-105">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-title">
            Move {row.name} to the {TRASH_NAME}?
          </AlertDialogTitle>
          <AlertDialogDescription className="text-small">
            You can restore it from there. If it doesn't fit, nothing is deleted.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AffectedList
          label={`Moves to the ${TRASH_NAME}`}
          names={[isFolder ? `${row.path}/` : row.path]}
        />
        {isFolder ? (
          <p role="status" className="text-small">
            {contents.isPending ? "Counting what is in it…" : null}
            {contents.data ? describe(contents.data) : null}
          </p>
        ) : null}
        {contents.data?.repository ? (
          <p className="text-small text-amber-700 dark:text-amber-400">
            It also contains a git repository of its own, with its whole history.
          </p>
        ) : null}
        {(problem ?? contents.error) ? (
          <p role="alert" className="text-small text-destructive">
            {problem ?? contents.error?.message}
          </p>
        ) : null}
        <AlertDialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={busy || !ready}
            onClick={() => {
              setBusy(true);
              setProblem(null);
              onConfirm().then(onClose, (error: unknown) => {
                setBusy(false);
                setProblem(error instanceof Error ? error.message : String(error));
              });
            }}
          >
            {busy ? "Moving…" : `Move to ${TRASH_NAME}`}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
