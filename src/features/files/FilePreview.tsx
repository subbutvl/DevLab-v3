import { Code, FileQuestion, Folder, FolderOpen } from "lucide-react";
import { lazy, Suspense, useState, type ReactNode } from "react";
import { CopyButton } from "@/components/common/CopyButton";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { SegmentedControl } from "@/components/common/SegmentedControl";
import { Button } from "@/components/ui/button";
import { basename, relDirname } from "@/core/paths";
import { AppError } from "@/lib/ipc/errors";
import { revealFile, type OpenedFile } from "@/lib/ipc/files";
import { formatBytes, formatDateTime } from "@/lib/utils/format";
import { REVEAL_LABEL } from "@/lib/utils/platform";
import { toastError } from "@/lib/utils/toast";
import { useOpenedFile } from "./queries";

const CodeView = lazy(async () => ({ default: (await import("./CodeView")).CodeView }));
const Markdown = lazy(async () => ({
  default: (await import("@/components/common/Markdown")).Markdown,
}));

export interface FilePreviewProps {
  projectPath: string;
  /** Relative to the project. Give each file its own `key`. */
  file: string;
  onOpenFile: (path: string) => void;
  /** Opens the project, not just this file. */
  editorLabel: string;
  onOpenEditor: () => void;
}

const isMarkdown = (file: string) => /\.(md|markdown)$/i.test(file);

export function FilePreview(props: FilePreviewProps) {
  const { projectPath, file, onOpenFile, editorLabel, onOpenEditor } = props;
  const opened = useOpenedFile(projectPath, file);
  const [view, setView] = useState<"rendered" | "source">("rendered");
  const canRender = isMarkdown(file) && opened.data?.content.kind === "text";

  // Links and git's own files. Trying again or showing them in the file manager can't work.
  const refused = opened.error instanceof AppError && opened.error.code === "NOT_ALLOWED";

  const reveal = () => {
    revealFile(projectPath, file).catch((error: unknown) => {
      toastError("Couldn't show the file", error);
    });
  };
  const actions = (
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

  let body: ReactNode;
  if (opened.isError) {
    body = refused ? (
      <EmptyState
        icon={FileQuestion}
        title="Can't show this file"
        hint={opened.error.message}
        action={actions}
      />
    ) : (
      <ErrorPanel
        title="Couldn't open the file"
        error={opened.error}
        onRetry={() => void opened.refetch()}
      />
    );
  } else if (opened.isPending) {
    body = <Loading />;
  } else {
    body = (
      <Suspense fallback={<Loading />}>
        <FileContent
          opened={opened.data}
          file={file}
          rendered={canRender && view === "rendered"}
          onOpenFile={onOpenFile}
          actions={actions}
        />
      </Suspense>
    );
  }

  return (
    <section aria-label={`Preview of ${file}`} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex min-h-10 items-center gap-2 border-b px-3 py-1.5">
        <h2 className="truncate font-mono text-small" title={file}>
          {file}
        </h2>
        <CopyButton label="Copy the path in the project" text={file} />
        {opened.data && opened.data.content.kind !== "folder" ? (
          <span
            className="shrink-0 text-caption text-muted-foreground"
            title={`Changed ${formatDateTime(opened.data.modifiedAt)}`}
          >
            {formatBytes(opened.data.sizeBytes)}
          </span>
        ) : null}
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {canRender ? (
            <SegmentedControl
              label="Markdown view"
              options={[
                { value: "rendered", label: "Rendered" },
                { value: "source", label: "Source" },
              ]}
              value={view}
              onChange={setView}
            />
          ) : null}
          {refused ? null : (
            <Button
              variant="ghost"
              size="icon-sm"
              title={REVEAL_LABEL}
              aria-label={`${REVEAL_LABEL}: ${basename(file)}`}
              onClick={reveal}
            >
              <FolderOpen aria-hidden />
            </Button>
          )}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">{body}</div>
    </section>
  );
}

interface FileContentProps {
  opened: OpenedFile;
  file: string;
  rendered: boolean;
  onOpenFile: (path: string) => void;
  /** Offered when DevLab can't show the file. */
  actions: ReactNode;
}

function FileContent({ opened, file, rendered, onOpenFile, actions }: FileContentProps) {
  const { content, sizeBytes, modifiedAt } = opened;
  switch (content.kind) {
    case "text":
      return rendered ? (
        <div className="p-4">
          <Markdown text={content.text} files={{ folder: relDirname(file), onOpen: onOpenFile }} />
        </div>
      ) : (
        <CodeView text={content.text} fileName={basename(file)} />
      );
    case "image":
      // Scripts in an SVG don't run in <img>, and it can't load anything else.
      return (
        <div className="flex min-h-full items-center justify-center p-4">
          <img
            src={`data:${content.mime};base64,${content.data}`}
            alt={basename(file)}
            className="max-w-full border bg-muted/40"
          />
        </div>
      );
    case "folder":
      return (
        <EmptyState
          icon={Folder}
          title="This is a folder"
          hint="Open it in the list on the left to see its files."
        />
      );
    case "binary":
    case "tooLarge":
      return (
        <EmptyState
          icon={FileQuestion}
          title={content.kind === "binary" ? "Not a text file" : "Too large to show"}
          hint={`${formatBytes(sizeBytes)} · changed ${formatDateTime(modifiedAt)}. ${
            content.kind === "binary"
              ? "DevLab shows UTF-8 text and images."
              : "DevLab shows text up to 1 MB and images up to 10 MB."
          }`}
          action={actions}
        />
      );
  }
}

function Loading() {
  return (
    <div role="status" aria-label="Loading the file" className="flex flex-col gap-2 p-4">
      <div className="h-4 w-1/2 animate-pulse rounded-md bg-muted" />
      <div className="h-4 w-1/3 animate-pulse rounded-md bg-muted" />
    </div>
  );
}
