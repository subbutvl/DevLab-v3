import { FolderPlus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { pluralize } from "@/lib/utils/format";
import { toastError } from "@/lib/utils/toast";
import { useAddScanRoot, useScanRoots } from "./queries";
import { ScanImportFlow } from "./ScanImportFlow";

export interface AddProjectsDialogProps {
  onClose: () => void;
}

/** "Add projects": choose which roots to scan, then review what's new. Mount it to open it. */
export function AddProjectsDialog({ onClose }: AddProjectsDialogProps) {
  const roots = useScanRoots();
  const addRoot = useAddScanRoot();
  // Tracks what is unchecked, so a folder added here starts out checked.
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const [scanning, setScanning] = useState(false);

  const list = roots.data ?? [];
  const chosen = list.filter((root) => !excluded.has(root.id));

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-190">
        <DialogHeader>
          <DialogTitle>Add projects</DialogTitle>
          <DialogDescription>
            {scanning
              ? "Known projects are updated; new ones are listed here for you to review."
              : "Choose the folders to scan for new projects."}
          </DialogDescription>
        </DialogHeader>

        {scanning ? (
          <ScanImportFlow roots={chosen} onDone={onClose} onCancel={onClose} />
        ) : (
          <>
            {roots.isError ? (
              <p role="alert" className="text-small text-destructive">
                Couldn't load folders: {roots.error.message}
              </p>
            ) : null}
            {list.length > 0 ? (
              <ul className="flex min-h-0 flex-col divide-y overflow-auto rounded-md border">
                {list.map((root) => (
                  <li key={root.id}>
                    <label className="flex h-9 items-center gap-2 px-3">
                      <Checkbox
                        checked={!excluded.has(root.id)}
                        onCheckedChange={(checked) => {
                          const next = new Set(excluded);
                          if (checked === true) next.delete(root.id);
                          else next.add(root.id);
                          setExcluded(next);
                        }}
                      />
                      <span className="truncate font-mono text-small" title={root.path}>
                        {root.path}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            ) : null}
            <DialogFooter className="sm:justify-between">
              <Button
                variant="outline"
                disabled={addRoot.isPending}
                onClick={() => {
                  addRoot.mutate(undefined, {
                    onError: (error) => {
                      toastError("Couldn't add the folder", error);
                    },
                  });
                }}
              >
                <FolderPlus aria-hidden />
                Add folder
              </Button>
              <Button
                disabled={chosen.length === 0}
                onClick={() => {
                  setScanning(true);
                }}
              >
                Scan {pluralize(chosen.length, "folder")}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
