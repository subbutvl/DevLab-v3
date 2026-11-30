import { Code, FileQuestion, FolderOpen } from "lucide-react";
import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { Button } from "@/components/ui/button";
import { AppError } from "@/lib/ipc/errors";
import { revealFile } from "@/lib/ipc/files";
import { useDraftOf, useDraftStore } from "@/lib/stores/draft";
import { REVEAL_LABEL } from "@/lib/utils/platform";
import { toastError } from "@/lib/utils/toast";
import { ConflictBanner, type Conflict } from "./ConflictBanner";
import { FilePreviewHeader } from "./FilePreviewHeader";
import { LoadingFile } from "./LoadingFile";
import { OtherContent } from "./OtherContent";
import { useOpenedFile } from "./queries";
import { TextFile, type TextView } from "./TextFile";
import { useSaveDraft } from "./useSaveDraft";

export interface FilePreviewProps {
  project: { id: string; path: string };
  /** Relative to the project. Give each file its own `key`. */
  file: string;
  /** Opens a markdown file ready for editing. */
  startEditing: boolean;
  onOpenFile: (path: string) => void;
  /** Opens the project, not just this file. */
  editorLabel: string;
  onOpenEditor: () => void;
}

const isMarkdown = (file: string) => /\.(md|markdown)$/i.test(file);

/** Shows a file, and edits it if it's one of the types DevLab edits. */
export function FilePreview(props: FilePreviewProps) {
  const { project, file, startEditing, onOpenFile, editorLabel, onOpenEditor } = props;
  const opened = useOpenedFile(project.path, file);
  const draft = useDraftOf(project.id, file);
  const { save, isSaving } = useSaveDraft();
  const markdown = isMarkdown(file);
  const [view, setView] = useState<TextView>(() => {
    if (!markdown) return "source";
    return startEditing || draft ? "split" : "rendered";
  });

  const disk = opened.data?.content.kind === "text" ? opened.data.content : null;
  const errorCode = opened.error instanceof AppError ? opened.error.code : null;
  // Links and git's own files. Trying again or showing them in the file manager can't work.
  const refused = errorCode === "NOT_ALLOWED";

  let conflict: Conflict | null = null;
  if (draft && errorCode === "NOT_FOUND") conflict = "gone";
  else if (draft && opened.data && disk?.version !== draft.version) conflict = "changed";

  const change = (text: string) => {
    const { draft: current, setDraft } = useDraftStore.getState();
    const own = current?.projectId === project.id && current.file === file ? current : null;
    const base = own ?? (disk ? { baseText: disk.text, version: disk.version } : null);
    if (!base) return;
    const { baseText, version } = base;
    setDraft(
      text === baseText
        ? null
        : { projectId: project.id, projectPath: project.path, file, text, baseText, version },
    );
  };
  const editable = draft !== null || disk?.locked === null;

  const onSaveKey = useEffectEvent((event: KeyboardEvent) => {
    const isSave =
      (event.ctrlKey || event.metaKey) &&
      !event.shiftKey &&
      !event.altKey &&
      event.key.toLowerCase() === "s";
    if (!isSave) return;
    event.preventDefault();
    const busy = document.querySelector("[role=dialog], [role=alertdialog], [role=menu]");
    // A conflict has to be settled in its banner first.
    if (draft && !conflict && !busy && !event.repeat) void save();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      onSaveKey(event);
    };
    window.addEventListener("keydown", listener);
    return () => {
      window.removeEventListener("keydown", listener);
    };
  }, []);

  const reveal = () => {
    revealFile(project.path, file).catch((error: unknown) => {
      toastError("Couldn't show the file", error);
    });
  };
  const handOff = (
    <div className="flex gap-1.5">
      <Button variant="outline" onClick={onOpenEditor}>
        <Code aria-hidden />
        {editorLabel}
      </Button>
      {refused ? null : (
        <Button variant="outline" onClick={reveal}>
          <FolderOpen aria-hidden />
          {REVEAL_LABEL}
        </Button>
      )}
    </div>
  );

  const text = draft?.text ?? (opened.isError ? undefined : disk?.text);
  let body: ReactNode;
  if (text !== undefined) {
    // Also after an error: unsaved changes always stay on the screen.
    body = (
      <TextFile
        file={file}
        text={text}
        view={view}
        onChange={editable ? change : undefined}
        onOpenFile={onOpenFile}
      />
    );
  } else if (opened.isError) {
    body = refused ? (
      <EmptyState
        icon={FileQuestion}
        title="Can't show this file"
        hint={opened.error.message}
        action={handOff}
      />
    ) : (
      <ErrorPanel
        title="Couldn't open the file"
        error={opened.error}
        onRetry={() => void opened.refetch()}
      />
    );
  } else if (opened.isPending) {
    body = <LoadingFile />;
  } else {
    body = <OtherContent opened={opened.data} file={file} handOff={handOff} />;
  }

  return (
    <section aria-label={`Preview of ${file}`} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <FilePreviewHeader
        file={file}
        info={opened.data?.content.kind === "folder" ? undefined : opened.data}
        locked={draft ? null : (disk?.locked ?? null)}
        view={text !== undefined && markdown ? view : null}
        canSplit={editable}
        onViewChange={setView}
        unsaved={draft !== null}
        onSave={
          editable
            ? {
                run: () => void save(),
                // With a conflict, saving would only report it again.
                disabled: draft === null || isSaving || conflict !== null,
                busy: isSaving,
              }
            : null
        }
        onReveal={refused ? null : reveal}
      />
      {conflict ? (
        <ConflictBanner
          conflict={conflict}
          file={file}
          onReload={() => {
            useDraftStore.getState().setDraft(null);
          }}
          onOverwrite={() => void save({ overwrite: true })}
        />
      ) : null}
      <div className="min-h-0 flex-1 overflow-auto">{body}</div>
    </section>
  );
}
