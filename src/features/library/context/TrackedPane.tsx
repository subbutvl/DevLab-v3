import { isItemSource } from "@/core/kits/compose";
import { useNavigate } from "@tanstack/react-router";
import { CircleAlert, Download, FolderTree, KeyRound, Unlink } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { AffectedList } from "@/components/common/AffectedList";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { Button } from "@/components/ui/button";
import { shortHash } from "@/core/git/history";
import { canUpdate, type DriftFile, type TrackedTexts } from "@/core/kits/drift";
import type { Project } from "@/core/types";
import { TextFile } from "@/features/files";
import { toastError } from "@/lib/utils/toast";
import { SideBySide } from "../SideBySide";
import { DRIFT_LABELS } from "./driftLabels";
import { useDetach, useTrackedTexts } from "./useProjectContext";

export interface TrackedPaneProps {
  project: Project;
  /** Give each file its own `key`, so that the next one is hidden again. */
  item: DriftFile;
  onUpdate: () => void;
}

/** One tracked file: its state, and both versions. */
export function TrackedPane({ project, item, onUpdate }: TrackedPaneProps) {
  const navigate = useNavigate();
  const detach = useDetach(project);
  const { file, state, problem, isMcp } = item;
  const [shown, setShown] = useState(!isMcp);
  const [detaching, setDetaching] = useState(false);
  const comparable = state !== "unknown";
  const texts = useTrackedTexts(project, shown && comparable ? file : null);
  const { label, hint } = DRIFT_LABELS[state];

  let body: ReactNode;
  if (!comparable) {
    body = (
      <EmptyState
        icon={CircleAlert}
        title="Can't be compared"
        hint={problem ?? "Unknown reason."}
      />
    );
  } else if (!shown) {
    body = (
      <EmptyState
        icon={KeyRound}
        title="This file can contain keys"
        hint="MCP settings often contain passwords or keys. DevLab only shows them when you ask."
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
    );
  } else if (texts.isError) {
    body = (
      <ErrorPanel
        title="Couldn't read the file"
        error={texts.error}
        onRetry={() => void texts.refetch()}
      />
    );
  } else if (!texts.data) {
    body = (
      <div role="status" aria-label="Loading the file" className="p-4">
        <div className="h-24 animate-pulse rounded-lg bg-muted" />
      </div>
    );
  } else {
    body = <Versions path={file.targetPath} texts={texts.data} />;
  }

  return (
    <section aria-label="Tracked file" className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-col gap-1.5 border-b px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="min-w-0 flex-1 truncate font-mono text-small" title={file.targetPath}>
            {file.targetPath}
          </h2>
          {canUpdate(item) ? (
            <Button size="sm" onClick={onUpdate}>
              <Download aria-hidden />
              Update from library…
            </Button>
          ) : null}
          {comparable && state !== "missing" ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void navigate({
                  to: "/projects/$projectId",
                  params: { projectId: project.id },
                  search: { tab: "files", file: file.targetPath },
                });
              }}
            >
              <FolderTree aria-hidden />
              Open in Files
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="icon-sm"
            title="Stop tracking…"
            aria-label={`Stop tracking ${file.targetPath}`}
            onClick={() => {
              setDetaching(true);
            }}
          >
            <Unlink aria-hidden />
          </Button>
        </div>
        <p className="text-small">
          <strong className="font-medium">{label}.</strong> {hint}
        </p>
        <p className="truncate text-caption text-muted-foreground">
          From {file.itemId}/{file.file}
          {isItemSource(file.kit) ? "" : ` · kit ${file.kit}`}
          {file.sourceCommit ? ` · commit ${shortHash(file.sourceCommit)}` : ""}
        </p>
      </div>
      {body}

      {detaching ? (
        <ConfirmDialog
          title="Stop tracking this file?"
          confirmLabel="Stop tracking"
          variant="default"
          onConfirm={() => {
            detach(file.targetPath)
              .then(() => toast.success(`${file.targetPath} isn't tracked any more`))
              .catch((error: unknown) => {
                toastError("Couldn't stop tracking the file", error);
              });
          }}
          onClose={() => {
            setDetaching(false);
          }}
        >
          <p>
            This only changes .devlab/kit.json. The file itself stays as it is, and DevLab
            doesn&apos;t compare it with the library any more. Applying a kit can track it again.
          </p>
          <AffectedList label="Not tracked any more" names={[file.targetPath]} wrap />
        </ConfirmDialog>
      ) : null}
    </section>
  );
}

function Versions({ path, texts }: { path: string; texts: TrackedTexts }) {
  const { local, library } = texts;
  const problem =
    local.kind === "problem" ? local.message : library.kind === "problem" ? library.message : null;
  if (problem !== null || local.kind === "problem" || library.kind === "problem") {
    return <EmptyState icon={CircleAlert} title="Can't be compared" hint={problem ?? "Refresh."} />;
  }
  if (local.kind === "none") {
    return (
      <>
        <p className="border-b px-3 py-1 text-caption text-muted-foreground">
          In the library, with this project&apos;s details
        </p>
        <div className="min-h-0 flex-1 overflow-auto">
          <TextFile
            file={path}
            text={library.text}
            view="source"
            onChange={undefined}
            onOpenFile={() => undefined} // only rendered Markdown has links
          />
        </div>
      </>
    );
  }
  return (
    <>
      <div className="grid grid-cols-2 border-b text-caption text-muted-foreground">
        <p className="border-r px-3 py-1">Now in the project</p>
        <p className="px-3 py-1">In the library, with this project&apos;s details</p>
      </div>
      <SideBySide left={local.text} right={library.text} label={`Changes in ${path}`} />
    </>
  );
}
