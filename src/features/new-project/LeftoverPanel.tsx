import { FolderOpen, Trash2 } from "lucide-react";
import { useState } from "react";
import { AffectedList } from "@/components/common/AffectedList";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { revealLeftover, trashLeftover, type Leftover } from "@/lib/ipc/scaffold";
import { REVEAL_LABEL, TRASH_NAME } from "@/lib/utils/platform";
import { toastError } from "@/lib/utils/toast";

export interface LeftoverPanelProps {
  leftover: Leftover;
  onTrashed: () => void;
}

/** What a failed creation left. It's only deleted when the user asks (ADR-0011 §10). */
export function LeftoverPanel({ leftover, onTrashed }: LeftoverPanelProps) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <p>What the tool created so far is still in DevLab&apos;s own folder:</p>
      <p className="font-mono text-caption">{leftover.path}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            revealLeftover(leftover.id).catch((error: unknown) => {
              toastError("Couldn't show the folder", error);
            });
          }}
        >
          <FolderOpen aria-hidden />
          {REVEAL_LABEL}
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => {
            setAsking(true);
          }}
        >
          <Trash2 aria-hidden />
          Move to {TRASH_NAME}…
        </Button>
      </div>
      {asking ? (
        <ConfirmDialog
          title={`Move it to the ${TRASH_NAME}?`}
          confirmLabel={`Move to ${TRASH_NAME}`}
          onConfirm={() => {
            setBusy(true);
            trashLeftover(leftover.id)
              .then(onTrashed, (error: unknown) => {
                toastError("Couldn't move the folder", error);
              })
              .finally(() => {
                setBusy(false);
              });
          }}
          onClose={() => {
            setAsking(false);
          }}
        >
          <p>You can restore it from there.</p>
          <AffectedList label="What is deleted" names={[leftover.path]} wrap />
        </ConfirmDialog>
      ) : null}
    </>
  );
}
