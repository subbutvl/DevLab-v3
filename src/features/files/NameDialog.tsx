import { useId, useState, type SyntheticEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { validateFileName } from "@/core/files/names";

export interface NameDialogProps {
  title: string;
  /** Says what happens, and to what. */
  description: string;
  initialName: string;
  confirmLabel: string;
  /** Its error is shown in the dialog. */
  onSubmit: (name: string) => Promise<void>;
  onClose: () => void;
}

/** Asks for the name of a file or folder. Mount it to open it. */
export function NameDialog(props: NameDialogProps) {
  const { title, description, initialName, confirmLabel, onSubmit, onClose } = props;
  const id = useId();
  const [name, setName] = useState(initialName);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    const found = validateFileName(name);
    setProblem(found);
    if (found !== null || busy) return;
    setBusy(true);
    onSubmit(name).then(onClose, (error: unknown) => {
      setBusy(false);
      setProblem(error instanceof Error ? error.message : String(error));
    });
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent className="sm:max-w-105">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle className="text-title">{title}</DialogTitle>
            <DialogDescription className="text-small break-all">{description}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-name`} className="text-small font-medium">
              Name
            </label>
            <Input
              id={`${id}-name`}
              className="font-mono"
              value={name}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={problem !== null}
              aria-describedby={problem ? `${id}-problem` : undefined}
              onFocus={(event) => {
                // Like the file manager: selects the name without its extension.
                const dot = initialName.lastIndexOf(".");
                event.target.setSelectionRange(0, dot > 0 ? dot : initialName.length);
              }}
              onChange={(event) => {
                setName(event.target.value);
                setProblem(null);
              }}
            />
            {problem ? (
              <p id={`${id}-problem`} role="alert" className="text-small text-destructive">
                {problem}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || name === initialName}>
              {confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
