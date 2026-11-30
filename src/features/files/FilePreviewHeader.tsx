import { FolderOpen, Loader2, Lock, Save } from "lucide-react";
import { CopyButton } from "@/components/common/CopyButton";
import { SegmentedControl } from "@/components/common/SegmentedControl";
import { UnsavedDot } from "@/components/common/UnsavedDot";
import { Button } from "@/components/ui/button";
import { basename } from "@/core/paths";
import type { LockReason } from "@/lib/ipc/files";
import { formatBytes, formatDateTime } from "@/lib/utils/format";
import { REVEAL_LABEL } from "@/lib/utils/platform";
import type { TextView } from "./TextFile";

const LOCK_REASONS: Record<LockReason, string> = {
  type: "Read-only: DevLab doesn't edit this type of file",
  mixedLineEndings: "Read-only: this file mixes line endings, and saving would change them all",
  readOnly: "Read-only: the file is marked as read-only",
};

const VIEWS: readonly { value: TextView; label: string }[] = [
  { value: "rendered", label: "Rendered" },
  { value: "split", label: "Split" },
  { value: "source", label: "Source" },
];

export interface FilePreviewHeaderProps {
  file: string;
  info: { sizeBytes: number; modifiedAt: string | null } | undefined;
  /** Why the text can't be edited, or null. */
  locked: LockReason | null;
  /** Null if there is only one view. */
  view: TextView | null;
  /** The split view is for editing. */
  canSplit: boolean;
  onViewChange: (view: TextView) => void;
  unsaved: boolean;
  /** Null if the file can't be edited. */
  onSave: { run: () => void; disabled: boolean; busy: boolean } | null;
  /** Null if it can't be shown in the file manager. */
  onReveal: (() => void) | null;
}

export function FilePreviewHeader(props: FilePreviewHeaderProps) {
  const { file, info, locked, view, canSplit, onViewChange, unsaved, onSave, onReveal } = props;
  return (
    <div className="flex min-h-10 items-center gap-2 border-b px-3 py-1.5">
      <h2 className="truncate font-mono text-small" title={file}>
        {file}
      </h2>
      {unsaved ? <UnsavedDot /> : null}
      <CopyButton label="Copy the path in the project" text={file} />
      {info ? (
        <span
          className="shrink-0 text-caption text-muted-foreground"
          title={`Changed ${formatDateTime(info.modifiedAt)}`}
        >
          {formatBytes(info.sizeBytes)}
        </span>
      ) : null}
      {locked ? (
        <span
          role="img"
          aria-label={LOCK_REASONS[locked]}
          title={LOCK_REASONS[locked]}
          className="shrink-0 text-muted-foreground"
        >
          <Lock className="size-3.5" aria-hidden />
        </span>
      ) : null}
      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        {view ? (
          <SegmentedControl
            label="Markdown view"
            options={VIEWS.filter((option) => canSplit || option.value !== "split")}
            value={view}
            onChange={onViewChange}
          />
        ) : null}
        {onSave ? (
          <Button
            disabled={onSave.disabled}
            title="Save (Ctrl/Cmd+S)"
            aria-busy={onSave.busy}
            onClick={onSave.run}
          >
            {onSave.busy ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />}
            Save
          </Button>
        ) : null}
        {onReveal ? (
          <Button
            variant="ghost"
            size="icon-sm"
            title={REVEAL_LABEL}
            aria-label={`${REVEAL_LABEL}: ${basename(file)}`}
            onClick={onReveal}
          >
            <FolderOpen aria-hidden />
          </Button>
        ) : null}
      </div>
    </div>
  );
}
