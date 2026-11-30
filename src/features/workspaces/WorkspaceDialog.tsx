import { useState, type SyntheticEvent } from "react";
import { WorkspaceDot } from "@/components/common/WorkspaceDot";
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
import {
  isWorkspaceColor,
  validateWorkspaceName,
  WORKSPACE_COLORS,
  WORKSPACE_NAME_MAX,
  type WorkspaceColor,
} from "@/core/workspaces";
import type { WorkspaceWithCount } from "@/db/workspaces";
import { useSaveWorkspace } from "./queries";

export interface WorkspaceDialogProps {
  /** The workspace to edit, or null to create one. */
  workspace: WorkspaceWithCount | null;
  onClose: () => void;
}

/** Creates a workspace, or renames and recolors one. Mount it to open it. */
export function WorkspaceDialog({ workspace, onClose }: WorkspaceDialogProps) {
  const save = useSaveWorkspace();
  const [name, setName] = useState(workspace?.name ?? "");
  const [color, setColor] = useState<WorkspaceColor>(
    workspace && isWorkspaceColor(workspace.color) ? workspace.color : "blue",
  );
  const [submitted, setSubmitted] = useState(false);

  const problem = submitted ? (validateWorkspaceName(name) ?? save.error?.message ?? null) : null;

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (validateWorkspaceName(name) !== null || save.isPending) return;
    save.mutate({ id: workspace?.id ?? null, input: { name, color } }, { onSuccess: onClose });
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
            <DialogTitle className="text-title">
              {workspace ? "Edit workspace" : "New workspace"}
            </DialogTitle>
            <DialogDescription className="text-small">
              Workspaces group projects inside DevLab. Folders on disk don't move.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="workspace-name" className="text-small font-medium">
              Name
            </label>
            <Input
              id="workspace-name"
              value={name}
              maxLength={WORKSPACE_NAME_MAX}
              autoComplete="off"
              aria-invalid={problem !== null}
              aria-describedby={problem ? "workspace-name-problem" : undefined}
              onChange={(event) => {
                setName(event.target.value);
                save.reset();
              }}
            />
            {problem ? (
              <p id="workspace-name-problem" role="alert" className="text-small text-destructive">
                {problem}
              </p>
            ) : null}
          </div>

          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-small font-medium">Color</legend>
            <div className="flex flex-wrap gap-1">
              {WORKSPACE_COLORS.map((option) => (
                <label
                  key={option}
                  title={option}
                  className="relative flex size-7 cursor-pointer items-center justify-center rounded-md border border-transparent has-checked:border-foreground has-checked:bg-muted has-focus-visible:ring-2 has-focus-visible:ring-ring"
                >
                  <input
                    type="radio"
                    name="workspace-color"
                    value={option}
                    aria-label={option}
                    checked={color === option}
                    className="sr-only"
                    onChange={() => {
                      setColor(option);
                    }}
                  />
                  <WorkspaceDot color={option} className="size-3.5" />
                </label>
              ))}
            </div>
          </fieldset>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {workspace ? "Save" : "Create workspace"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
