import { useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { afterRename, isAtOrInside } from "@/core/files/names";
import type { EntryRow } from "@/core/files/tree";
import { relDirname } from "@/core/paths";
import { createEntry, renameEntry, revealFile, trashEntry } from "@/lib/ipc/files";
import { queryKeys } from "@/lib/queryKeys";
import { useDraftStore } from "@/lib/stores/draft";
import { useFilesStore } from "@/lib/stores/files";
import { TRASH_NAME } from "@/lib/utils/platform";
import { toastError } from "@/lib/utils/toast";
import { NameDialog } from "./NameDialog";
import { TrashDialog } from "./TrashDialog";

export interface FileActions {
  /** `near` is a folder, or a file or link in the folder to use. Null is the project. */
  create: (kind: "file" | "folder", near: EntryRow | null) => void;
  rename: (row: EntryRow) => void;
  trash: (row: EntryRow) => void;
  reveal: (row: EntryRow) => void;
}

export interface FileActionsInput {
  project: { id: string; path: string };
  /** The open file. */
  file: string | null;
  onOpenFile: (path: string | null, options?: { replace?: boolean }) => void;
}

type OpenDialog =
  | { type: "create"; kind: "file" | "folder"; folder: string }
  | { type: "rename" | "trash"; row: EntryRow };

/** Creating, renaming and deleting. Each opens a dialog first. */
export function useFileActions(input: FileActionsInput): {
  actions: FileActions;
  /** Render this: it's the dialog that is open, if any. */
  dialogs: ReactNode;
} {
  const { project, file, onOpenFile } = input;
  const queryClient = useQueryClient();
  const setOpenFolders = useFilesStore((state) => state.setOpenFolders);
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const close = () => {
    setDialog(null);
  };

  const refreshFolders = () =>
    queryClient.invalidateQueries({ queryKey: queryKeys.files.folders(project.path) });

  /** Links can't be changed. Neither can something that holds unsaved changes. */
  const openFor = (type: "rename" | "trash", row: EntryRow) => {
    if (row.kind === "link") return;
    const { draft } = useDraftStore.getState();
    if (draft?.projectId === project.id && isAtOrInside(draft.file, row.path)) {
      toast.warning(`Save or discard your changes to ${draft.file} first`);
    } else setDialog({ type, row });
  };

  const create = async (kind: "file" | "folder", folder: string, name: string) => {
    const path = await createEntry(project.path, folder, name, kind);
    setOpenFolders(project.id, (open) => {
      const next = new Set(open);
      if (folder !== "") next.add(folder);
      if (kind === "folder") next.add(path);
      return next;
    });
    await refreshFolders();
    if (kind === "file") onOpenFile(path);
  };

  const rename = async (row: EntryRow, name: string) => {
    const path = await renameEntry(project.path, row.path, name);
    setOpenFolders(
      project.id,
      (open) => new Set([...open].map((folder) => afterRename(folder, row.path, path))),
    );
    if (file !== null && isAtOrInside(file, row.path)) {
      onOpenFile(afterRename(file, row.path, path), { replace: true });
    }
    await refreshFolders();
    void queryClient.invalidateQueries({ queryKey: queryKeys.readme(project.path) });
  };

  const trash = async (row: EntryRow) => {
    await trashEntry(project.path, row.path);
    toast.success(`Moved ${row.name} to the ${TRASH_NAME}`);
    setOpenFolders(
      project.id,
      (open) => new Set([...open].filter((folder) => !isAtOrInside(folder, row.path))),
    );
    if (file !== null && isAtOrInside(file, row.path)) onOpenFile(null, { replace: true });
    await refreshFolders();
    void queryClient.invalidateQueries({ queryKey: queryKeys.readme(project.path) });
  };

  const actions: FileActions = {
    create: (kind, near) => {
      const folder =
        near === null ? "" : near.kind === "folder" ? near.path : relDirname(near.path);
      setDialog({ type: "create", kind, folder });
    },
    rename: (row) => {
      openFor("rename", row);
    },
    trash: (row) => {
      openFor("trash", row);
    },
    reveal: (row) => {
      revealFile(project.path, row.path).catch((error: unknown) => {
        toastError(`Couldn't show ${row.name}`, error);
      });
    },
  };

  let dialogs: ReactNode = null;
  if (dialog?.type === "create") {
    const { kind, folder } = dialog;
    dialogs = (
      <NameDialog
        title={`New ${kind}`}
        description={folder === "" ? "In the project folder." : `In ${folder}/.`}
        initialName=""
        confirmLabel={`Create ${kind}`}
        onSubmit={(name) => create(kind, folder, name)}
        onClose={close}
      />
    );
  } else if (dialog?.type === "rename") {
    const { row } = dialog;
    dialogs = (
      <NameDialog
        title={`Rename ${row.name}`}
        description={`${row.path} gets a new name and stays in its folder. Links to it in other files don't change.`}
        initialName={row.name}
        confirmLabel="Rename"
        onSubmit={(name) => rename(row, name)}
        onClose={close}
      />
    );
  } else if (dialog?.type === "trash") {
    const { row } = dialog;
    dialogs = (
      <TrashDialog
        projectPath={project.path}
        row={row}
        onConfirm={() => trash(row)}
        onClose={close}
      />
    );
  }

  return { actions, dialogs };
}
