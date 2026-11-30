import { useState } from "react";
import { AffectedList } from "@/components/common/AffectedList";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Project } from "@/core/types";
import type { WorkspaceWithCount } from "@/db/workspaces";
import { WorkspaceSelect } from "@/features/workspaces";
import { pluralize } from "@/lib/utils/format";

export interface MoveProjectsDialogProps {
  projects: Project[];
  workspaces: WorkspaceWithCount[];
  /** Preselected, if it's a possible target. */
  initialTargetId?: string | undefined;
  onConfirm: (workspace: WorkspaceWithCount) => void;
  onClose: () => void;
}

/** Picks the target workspace and lists what moves. Mount it to open it. */
export function MoveProjectsDialog(props: MoveProjectsDialogProps) {
  const { projects, workspaces, onConfirm, onClose } = props;
  // Leave out the workspace that already holds all of them.
  const targets = workspaces.filter((workspace) =>
    projects.some((project) => project.workspaceId !== workspace.id),
  );
  const initial = targets.find((workspace) => workspace.id === props.initialTargetId);
  const [targetId, setTargetId] = useState((initial ?? targets[0])?.id ?? "");
  const target = targets.find((workspace) => workspace.id === targetId);
  const count = pluralize(projects.length, "project");

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-105">
        <DialogHeader>
          <DialogTitle className="text-title">Move {count} to another workspace</DialogTitle>
          <DialogDescription className="text-small">
            Only their workspace in DevLab changes. Folders on disk don't move.
          </DialogDescription>
        </DialogHeader>
        <AffectedList label="Projects to move" names={projects.map((project) => project.name)} />
        {targets.length > 0 ? (
          <WorkspaceSelect
            label="Move to"
            workspaces={targets}
            value={targetId}
            onChange={setTargetId}
          />
        ) : (
          <p className="text-small text-muted-foreground">
            There is no other workspace. Create one in the sidebar first.
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!target}
            onClick={() => {
              if (target) onConfirm(target);
            }}
          >
            Move {count}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
