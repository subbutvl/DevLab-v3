import { TriangleAlert } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { Button } from "@/components/ui/button";

export type Conflict = "changed" | "gone";

export interface ConflictBannerProps {
  conflict: Conflict;
  file: string;
  /** Drops the user's changes. */
  onReload: () => void;
  /** Replaces what is on disk. */
  onOverwrite: () => void;
}

/** Another program changed or removed the file that is being edited. */
export function ConflictBanner({ conflict, file, onReload, onOverwrite }: ConflictBannerProps) {
  const [asking, setAsking] = useState<"reload" | "overwrite" | null>(null);
  const gone = conflict === "gone";
  const name = <span className="font-mono break-all text-foreground">{file}</span>;
  const close = () => {
    setAsking(null);
  };

  return (
    <>
      <div
        role="alert"
        className="flex items-center gap-2 border-b border-amber-500/40 bg-amber-500/10 px-3 py-1.5"
      >
        <TriangleAlert className="size-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
        <p className="flex-1 text-small">
          {gone
            ? "This file was moved or deleted. Your changes aren't saved."
            : "Another program changed this file. Your changes aren't saved."}
        </p>
        <Button
          variant="outline"
          size="xs"
          onClick={() => {
            setAsking("reload");
          }}
        >
          {gone ? "Discard my changes…" : "Reload…"}
        </Button>
        <Button
          variant="outline"
          size="xs"
          onClick={() => {
            setAsking("overwrite");
          }}
        >
          {gone ? "Save as a new file…" : "Overwrite…"}
        </Button>
      </div>
      {asking === "reload" ? (
        <ConfirmDialog
          title="Discard your changes?"
          confirmLabel="Discard changes"
          onConfirm={onReload}
          onClose={close}
        >
          <p>Your unsaved changes to {name} are lost. The file on disk doesn't change.</p>
        </ConfirmDialog>
      ) : null}
      {asking === "overwrite" ? (
        <ConfirmDialog
          title={gone ? "Create the file again?" : "Overwrite the file?"}
          confirmLabel={gone ? "Create file" : "Overwrite"}
          onConfirm={onOverwrite}
          onClose={close}
        >
          <p>
            {gone ? (
              <>{name} is created again, with your text.</>
            ) : (
              <>
                {name} is replaced with your text. The other program's changes are lost, and DevLab
                can't bring them back.
              </>
            )}
          </p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}
