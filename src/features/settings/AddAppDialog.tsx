import { useState, type SyntheticEvent } from "react";
import { toast } from "sonner";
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
import { parseLines, type AppKind } from "@/core/apps";
import { useAddCustomApp } from "@/features/launch";
import { LinesInput } from "./LinesInput";

const HINTS: Record<AppKind, string> = {
  editor: "One per line. {path} becomes the project's folder.",
  terminal:
    "One per line; often none are needed. It starts in the project's folder. {path} becomes that folder, but shells such as PowerShell can't use it.",
};

export interface AddAppDialogProps {
  kind: AppKind;
  onClose: () => void;
}

/**
 * Asks for the name and arguments. The program itself is chosen and confirmed in native
 * dialogs opened by Rust (ADR-0007 §7). Mount it to open it.
 */
export function AddAppDialog({ kind, onClose }: AddAppDialogProps) {
  const add = useAddCustomApp();
  const [label, setLabel] = useState("");
  const [args, setArgs] = useState(kind === "editor" ? "{path}" : "");

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    if (add.isPending || label.trim() === "") return;
    add.mutate(
      { kind, label, args: parseLines(args) },
      {
        onSuccess: (added) => {
          if (!added) return; // cancelled in a native dialog: keep what was typed
          toast.success(`Added ${label.trim()}`);
          onClose();
        },
      },
    );
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        // The native dialogs can't be closed from here.
        if (!open && !add.isPending) onClose();
      }}
    >
      <DialogContent className="sm:max-w-140">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle className="text-title">
              {kind === "editor" ? "Add an editor" : "Add a terminal"}
            </DialogTitle>
            <DialogDescription className="text-small">
              Next, you choose the program and confirm exactly what DevLab may start.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="app-label" className="text-small font-medium">
              Name
            </label>
            <Input
              id="app-label"
              value={label}
              maxLength={40}
              autoComplete="off"
              onChange={(event) => {
                setLabel(event.target.value);
              }}
            />
          </div>
          <LinesInput
            id="app-args"
            label="Arguments"
            hint={HINTS[kind]}
            value={args}
            onChange={setArgs}
          />
          {add.error ? (
            <p role="alert" className="text-small break-words text-destructive">
              {add.error.message}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" disabled={add.isPending} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={add.isPending || label.trim() === ""}>
              {add.isPending ? "Waiting for you…" : "Choose program…"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
