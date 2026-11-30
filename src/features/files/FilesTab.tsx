import { Ellipsis, FilePlus, FileText, FolderPlus, FolderX, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { contextMenuParts, dropdownMenuParts } from "@/components/common/menuParts";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { buildFolderPaths, parentFolders, treeRows, type EntryRow } from "@/core/files/tree";
import type { Project } from "@/core/types";
import { NO_FOLDERS, useFilesStore } from "@/lib/stores/files";
import { FileMenuItems } from "./FileMenuItems";
import { FilePreview } from "./FilePreview";
import { FileTree } from "./FileTree";
import { useFolders, useRefreshFiles } from "./queries";
import { useFileActions } from "./useFileActions";

export interface FilesTabProps {
  project: Project;
  /** Why its folder can't be read, or null. */
  unavailable: string | null;
  /** The open file, relative to the project. */
  file: string | null;
  /** Opens the file ready for editing. */
  startEditing: boolean;
  /** Null closes the file. */
  onOpenFile: (path: string | null, options?: { replace?: boolean }) => void;
  editorLabel: string;
  onOpenEditor: () => void;
}

/** A project's files: the tree, and the open file (SPEC-phase-2.md §2 and §3). */
export function FilesTab(props: FilesTabProps) {
  if (props.unavailable !== null) {
    return <EmptyState icon={FolderX} title="Files not available" hint={`${props.unavailable}.`} />;
  }
  return <AvailableFiles {...props} />;
}

function AvailableFiles(props: FilesTabProps) {
  const { project, file, startEditing, onOpenFile, editorLabel, onOpenEditor } = props;
  const open = useFilesStore((state) => state.openFolders[project.id] ?? NO_FOLDERS);
  const showIgnored = useFilesStore((state) => state.showIgnored);
  const setShowIgnored = useFilesStore((state) => state.setShowIgnored);
  const setOpenFolders = useFilesStore((state) => state.setOpenFolders);
  const folders = useFolders(project.path, open);
  const refresh = useRefreshFiles(project.path);
  const { actions, dialogs } = useFileActions({ project, file, onOpenFile });
  /** What the menus are for. Null is the project. */
  const [targetPath, setTargetPath] = useState<string | null>(null);
  const onTarget = useCallback((row: EntryRow | null) => {
    setTargetPath(row?.path ?? null);
  }, []);

  // Opening a file, also from a link, opens the folders it's in.
  useEffect(() => {
    if (file === null) return;
    setOpenFolders(project.id, (current) => new Set([...current, ...parentFolders(file)]));
  }, [file, project.id, setOpenFolders]);

  const toggle = useCallback(
    ({ path }: EntryRow) => {
      setOpenFolders(project.id, (current) => {
        const next = new Set(current);
        if (!next.delete(path)) next.add(path);
        return next;
      });
    },
    [project.id, setOpenFolders],
  );

  const buildFolders = useMemo(() => buildFolderPaths(project.stacks), [project.stacks]);
  const rows = useMemo(
    () => treeRows({ folders, open, buildFolders, showIgnored }),
    [folders, open, buildFolders, showIgnored],
  );

  // It may be hidden, renamed or deleted by now.
  const target =
    rows.find((row): row is EntryRow => row.type === "entry" && row.path === targetPath) ?? null;

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex w-70 shrink-0 flex-col border-r">
        <div className="flex min-h-10 items-center justify-between gap-2 border-b px-3 py-1.5">
          <label className="flex items-center gap-2 text-small">
            <Checkbox
              checked={showIgnored}
              onCheckedChange={(checked) => {
                setShowIgnored(checked === true);
              }}
            />
            Show ignored files
          </label>
          <div className="flex">
            <Button
              variant="ghost"
              size="icon-xs"
              title="New file"
              aria-label="New file"
              onClick={() => {
                actions.create("file", target);
              }}
            >
              <FilePlus aria-hidden />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              title="New folder"
              aria-label="New folder"
              onClick={() => {
                actions.create("folder", target);
              }}
            >
              <FolderPlus aria-hidden />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              title="Refresh"
              aria-label="Refresh the files"
              onClick={refresh}
            >
              <RotateCcw aria-hidden />
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  title={`Actions for ${target?.name ?? "the project folder"}`}
                  aria-label={`Actions for ${target?.name ?? "the project folder"}`}
                >
                  <Ellipsis aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <FileMenuItems parts={dropdownMenuParts} row={target} actions={actions} />
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
        <ContextMenu>
          <ContextMenuTrigger asChild>
            <div className="flex min-h-0 flex-1 flex-col">
              <FileTree
                rows={rows}
                selected={file}
                onToggle={toggle}
                onOpen={onOpenFile}
                onRetry={refresh}
                onRename={actions.rename}
                onTrash={actions.trash}
                onTarget={onTarget}
              />
            </div>
          </ContextMenuTrigger>
          <ContextMenuContent>
            <FileMenuItems parts={contextMenuParts} row={target} actions={actions} />
          </ContextMenuContent>
        </ContextMenu>
      </div>
      {file === null ? (
        <div className="min-w-0 flex-1">
          <EmptyState icon={FileText} title="No file open" hint="Choose a file to see it here." />
        </div>
      ) : (
        <FilePreview
          key={file}
          project={project}
          file={file}
          startEditing={startEditing}
          onOpenFile={onOpenFile}
          editorLabel={editorLabel}
          onOpenEditor={onOpenEditor}
        />
      )}
      {dialogs}
    </div>
  );
}
