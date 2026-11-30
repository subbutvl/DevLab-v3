import { useNavigate } from "@tanstack/react-router";
import { FolderTree, KeyRound } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { Button } from "@/components/ui/button";
import type { ContextFile } from "@/core/context/find";
import { mayContainKeys } from "@/core/context/patterns";
import { FileViewer } from "@/features/files";
import { AddToLibrary } from "./AddToLibrary";
import { ITEM_TYPE_INFO } from "./itemTypes";

export interface ContextPreviewProps {
  /** Give each file its own `key`, so that the next one is hidden again. */
  file: ContextFile;
}

/** One found file, read-only. */
export function ContextPreview({ file }: ContextPreviewProps) {
  const navigate = useNavigate();
  const [shown, setShown] = useState(!mayContainKeys(file.type));

  const openInFiles = (path: string) => {
    void navigate({
      to: "/projects/$projectId",
      params: { projectId: file.project.id },
      search: { tab: "files", file: path },
    });
  };
  const openButton = (
    <Button
      variant="outline"
      size="sm"
      onClick={() => {
        openInFiles(file.path);
      }}
    >
      <FolderTree aria-hidden />
      Open in Files
    </Button>
  );

  return (
    <section aria-label="Preview" className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-11 items-center gap-2 border-b px-3 py-1.5">
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="truncate font-mono text-small" title={file.path}>
            {file.path}
          </h2>
          <p className="truncate text-caption text-muted-foreground">
            {file.project.name} · {ITEM_TYPE_INFO[file.type].label}
          </p>
        </div>
        {/* Reads the file, so it waits for "Show" too. */}
        {shown ? <AddToLibrary file={file} /> : null}
        {openButton}
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {shown ? (
          <FileViewer
            projectPath={file.project.path}
            file={file.path}
            onOpenFile={openInFiles}
            handOff={openButton}
          />
        ) : (
          <EmptyState
            icon={KeyRound}
            title="This file can contain keys"
            hint="MCP settings often contain passwords or keys. DevLab only reads the file when you show it."
            action={
              <Button
                onClick={() => {
                  setShown(true);
                }}
              >
                Show
              </Button>
            }
          />
        )}
      </div>
    </section>
  );
}
