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
import type { ScanRootWithCount } from "@/db/scanRoots";
import { pluralize } from "@/lib/utils/format";

export interface RemoveRootDialogProps {
  root: ScanRootWithCount | null;
  onClose: () => void;
  onConfirm: (root: ScanRootWithCount, removeProjects: boolean) => void;
}

/**
 * Removing a scan root asks what happens to its projects (SPEC-phase-1.md §10): keep them
 * (marked "root removed") or remove them from DevLab. Folders on disk are never touched.
 */
export function RemoveRootDialog({ root, onClose, onConfirm }: RemoveRootDialogProps) {
  const count = root?.projectCount ?? 0;

  return (
    <AlertDialog
      open={root !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <AlertDialogContent className="sm:max-w-105">
        <AlertDialogHeader>
          <AlertDialogTitle>Stop scanning this folder?</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="flex flex-col gap-2 text-small">
              <span className="font-mono break-all text-foreground">{root?.path}</span>
              <span>
                DevLab stops scanning it and can no longer read files inside it.
                {count > 0
                  ? ` It holds ${pluralize(count, "project")} in DevLab: keep them in your list (marked "root removed"), or remove them from DevLab.`
                  : ""}{" "}
                Folders on disk are not touched.
              </span>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          {count > 0 ? (
            <>
              <AlertDialogAction
                variant="outline"
                onClick={() => {
                  if (root) onConfirm(root, false);
                }}
              >
                Keep projects
              </AlertDialogAction>
              <AlertDialogAction
                variant="destructive"
                onClick={() => {
                  if (root) onConfirm(root, true);
                }}
              >
                Remove {pluralize(count, "project")}
              </AlertDialogAction>
            </>
          ) : (
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (root) onConfirm(root, false);
              }}
            >
              Remove folder
            </AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
