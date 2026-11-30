import { useState } from "react";
import { toast } from "sonner";
import { AffectedList } from "@/components/common/AffectedList";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { WorkspaceWithCount } from "@/db/workspaces";
import { pluralize } from "@/lib/utils/format";
import { toastError } from "@/lib/utils/toast";
import { useDeleteWorkspace, useWorkspaceProjectNames } from "./queries";
import { WorkspaceSelect } from "./WorkspaceSelect";

export interface DeleteWorkspaceDialogProps {
  workspace: WorkspaceWithCount;
  /** The other workspaces; its projects move to one of them. Never empty. */
  others: WorkspaceWithCount[];
  onClose: () => void;
}

/** Deletes a workspace and moves its projects; never deletes projects (SPEC-phase-1.md §3). */
export function DeleteWorkspaceDialog({ workspace, others, onClose }: DeleteWorkspaceDialogProps) {
  const remove = useDeleteWorkspace();
  const names = useWorkspaceProjectNames(workspace.id);
  const [targetId, setTargetId] = useState(others[0]?.id ?? "");
  const target = others.find((other) => other.id === targetId);
  const count = names.data?.length ?? 0;

  const confirm = () => {
    remove.mutate(
      { id: workspace.id, targetId: targetId || null },
      {
        onSuccess: () => toast.success(`Deleted ${workspace.name}`),
        onError: (error) => {
          toastError(`Couldn't delete ${workspace.name}`, error);
        },
      },
    );
    onClose();
  };

  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <AlertDialogContent className="sm:max-w-105">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-title">
            Delete workspace "{workspace.name}"?
          </AlertDialogTitle>
          <AlertDialogDescription className="text-small">
            {names.isError
              ? `Couldn't list its projects: ${names.error.message}`
              : names.isPending
                ? "Checking its projects…"
                : count > 0
                  ? `${pluralize(count, "project")} will move to the workspace you choose. No projects are removed, and folders on disk are not touched.`
                  : "It has no projects. Folders on disk are not touched."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {names.data && count > 0 ? (
          <div className="flex flex-col gap-3">
            <AffectedList label="Projects that will move" names={names.data} />
            <WorkspaceSelect
              label="Move projects to"
              workspaces={others}
              value={targetId}
              onChange={setTargetId}
            />
          </div>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={!names.isSuccess || !target}
            onClick={confirm}
          >
            {count > 0
              ? `Move ${pluralize(count, "project")} and delete workspace`
              : "Delete workspace"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
