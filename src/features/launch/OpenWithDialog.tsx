import { useState, type SyntheticEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { resolveApp } from "@/core/apps";
import type { Project } from "@/core/types";
import { usePreferences } from "@/features/preferences";
import { useApps } from "./queries";

export interface OpenWithDialogProps {
  project: Project;
  /** Null = use the default editor. The caller remembers the choice and opens the project. */
  onConfirm: (editorId: string | null) => void;
  onClose: () => void;
}

/** Chooses the editor for one project (SPEC-phase-1.md §9). Mount it to open it. */
export function OpenWithDialog({ project, onConfirm, onClose }: OpenWithDialogProps) {
  const apps = useApps();
  const { preferences } = usePreferences();
  const [chosen, setChosen] = useState(project.editorId);

  const list = apps.data ?? [];
  const editors = list.filter((app) => app.kind === "editor");
  const fallback = resolveApp(list, "editor", [preferences.defaultEditorId]);
  const options = [
    {
      id: null,
      label: `Default editor${fallback ? ` (${fallback.label})` : ""}`,
      installed: fallback !== null,
    },
    ...editors,
  ];
  const canOpen = options.some((option) => option.id === chosen && option.installed);

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    if (canOpen) onConfirm(chosen);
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
            <DialogTitle className="text-title">Open {project.name} with</DialogTitle>
            <DialogDescription className="text-small">
              DevLab remembers this editor for this project.
            </DialogDescription>
          </DialogHeader>
          {apps.isError ? (
            <p role="alert" className="text-small text-destructive">
              Couldn't look for editors: {apps.error.message}
            </p>
          ) : null}
          <fieldset className="flex max-h-80 flex-col gap-0.5 overflow-auto">
            <legend className="sr-only">Editor</legend>
            {options.map(({ id, label, installed }) => (
              <label
                key={id ?? ""}
                className="flex h-8 items-center gap-2 rounded-md px-2 text-body has-checked:bg-muted has-disabled:text-muted-foreground"
              >
                <input
                  type="radio"
                  name="editor"
                  className="accent-primary"
                  checked={chosen === id}
                  disabled={!installed}
                  onChange={() => {
                    setChosen(id);
                  }}
                />
                {label}
                {installed ? null : <span className="ml-auto text-small">Not installed</span>}
              </label>
            ))}
          </fieldset>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!canOpen}>
              Open
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
