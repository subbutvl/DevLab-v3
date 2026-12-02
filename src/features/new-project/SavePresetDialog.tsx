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
import { PRESET_NAME_MAX, validatePresetName } from "@/core/stack/presets";
import { useSaveStackPreset } from "./presetQueries";

export interface SavePresetDialogProps {
  /** The labels of the choices, in the order of the catalog. */
  labels: readonly string[];
  choices: readonly string[];
  onClose: () => void;
}

/** Saves the chosen stack as the user's own preset. Mount it to open it. */
export function SavePresetDialog({ labels, choices, onClose }: SavePresetDialogProps) {
  const save = useSaveStackPreset();
  const [name, setName] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const problem = submitted ? (validatePresetName(name) ?? save.error?.message ?? null) : null;

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    // The dialog is rendered inside the new project's form, and React passes events on
    // through portals. Saving must not also start creating the project.
    event.stopPropagation();
    setSubmitted(true);
    if (validatePresetName(name) !== null || save.isPending) return;
    save.mutate(
      { name, choices },
      {
        onSuccess: (preset) => {
          toast.success(`Saved the preset "${preset.name}"`);
          onClose();
        },
      },
    );
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-105">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle className="text-title">Save as preset</DialogTitle>
            <DialogDescription className="text-small">
              Saves these choices in DevLab, so they can be chosen again with one click. The name
              and the other fields aren't part of it.
            </DialogDescription>
          </DialogHeader>
          <ul aria-label="Choices in the preset" className="flex flex-wrap gap-1">
            {labels.map((label) => (
              <li key={label} className="rounded-sm bg-muted px-1.5 py-0.5 text-caption">
                {label}
              </li>
            ))}
          </ul>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="preset-name" className="text-small font-medium">
              Name
            </label>
            <Input
              id="preset-name"
              value={name}
              maxLength={PRESET_NAME_MAX}
              autoComplete="off"
              aria-invalid={problem !== null}
              aria-describedby={problem ? "preset-name-problem" : undefined}
              onChange={(event) => {
                setName(event.target.value);
                save.reset();
              }}
            />
            {problem ? (
              <p id="preset-name-problem" role="alert" className="text-small text-destructive">
                {problem}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              Save preset
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
