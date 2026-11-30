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
import type { ProjectLocation } from "@/lib/ipc/project";

export interface LocateDialogProps {
  project: Project;
  location: ProjectLocation;
  onConfirm: () => void;
  onClose: () => void;
}

/** Confirms a project's new folder. Mount it to open it. */
export function LocateDialog({ project, location, onConfirm, onClose }: LocateDialogProps) {
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <AlertDialogContent className="sm:max-w-140">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-title">
            Use this folder for {project.name}?
          </AlertDialogTitle>
          <AlertDialogDescription className="text-small">
            Its name, stacks, git and activity are read again from the new folder. Its workspace,
            tags, notes, favorite and pin stay. Folders on disk don't change.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <dl className="flex flex-col gap-1 text-small">
          <dt className="text-muted-foreground">Old folder</dt>
          <dd className="font-mono break-all">{project.path}</dd>
          <dt className="mt-1 text-muted-foreground">New folder</dt>
          <dd className="font-mono break-all">{location.path}</dd>
        </dl>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>Use this folder</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
