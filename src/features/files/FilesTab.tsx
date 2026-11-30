import { FileText, FolderX, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useMemo } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { buildFolderPaths, parentFolders, treeRows, type EntryRow } from "@/core/files/tree";
import type { Project } from "@/core/types";
import { NO_FOLDERS, useFilesStore } from "@/lib/stores/files";
import { FilePreview } from "./FilePreview";
import { FileTree } from "./FileTree";
import { useFolders, useRefreshFiles } from "./queries";

export interface FilesTabProps {
  project: Project;
  /** Why its folder can't be read, or null. */
  unavailable: string | null;
  /** The open file, relative to the project. */
  file: string | null;
  onOpenFile: (path: string) => void;
  editorLabel: string;
  onOpenEditor: () => void;
}

/** A project's files: the tree and a read-only preview (SPEC-phase-2.md §2). */
export function FilesTab(props: FilesTabProps) {
  if (props.unavailable !== null) {
    return <EmptyState icon={FolderX} title="Files not available" hint={`${props.unavailable}.`} />;
  }
  return <AvailableFiles {...props} />;
}

function AvailableFiles(props: FilesTabProps) {
  const { project, file, onOpenFile, editorLabel, onOpenEditor } = props;
  const open = useFilesStore((state) => state.openFolders[project.id] ?? NO_FOLDERS);
  const showIgnored = useFilesStore((state) => state.showIgnored);
  const setShowIgnored = useFilesStore((state) => state.setShowIgnored);
  const setOpenFolders = useFilesStore((state) => state.setOpenFolders);
  const folders = useFolders(project.path, open);
  const refresh = useRefreshFiles(project.path);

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
          <Button
            variant="ghost"
            size="icon-xs"
            title="Refresh"
            aria-label="Refresh the files"
            onClick={refresh}
          >
            <RotateCcw aria-hidden />
          </Button>
        </div>
        <FileTree
          rows={rows}
          selected={file}
          onToggle={toggle}
          onOpen={onOpenFile}
          onRetry={refresh}
        />
      </div>
      {file === null ? (
        <div className="min-w-0 flex-1">
          <EmptyState icon={FileText} title="No file open" hint="Choose a file to see it here." />
        </div>
      ) : (
        <FilePreview
          key={file}
          projectPath={project.path}
          file={file}
          onOpenFile={onOpenFile}
          editorLabel={editorLabel}
          onOpenEditor={onOpenEditor}
        />
      )}
    </div>
  );
}
