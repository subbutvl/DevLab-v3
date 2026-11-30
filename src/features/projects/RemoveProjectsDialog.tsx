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
import type { Project } from "@/core/types";
import { pluralize } from "@/lib/utils/format";

export interface RemoveProjectsDialogProps {
  projects: Project[];
  onConfirm: () => void;
  onClose: () => void;
}

/** Removes projects from the list only; folders are never touched. Mount it to open it. */
export function RemoveProjectsDialog({ projects, onConfirm, onClose }: RemoveProjectsDialogProps) {
  const count = pluralize(projects.length, "project");
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <AlertDialogContent className="sm:max-w-105">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-title">Remove {count} from DevLab?</AlertDialogTitle>
          <AlertDialogDescription className="text-small">
            Folders on disk are not touched. A later scan can find these projects again, but what
            DevLab saved about them, such as their workspace, is lost.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AffectedList label="Projects to remove" names={projects.map((project) => project.name)} />
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onConfirm}>
            Remove {count}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
