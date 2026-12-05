import { Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import type { ArchiveProgress } from "@/lib/ipc/archive";
import { formatBytes } from "@/lib/utils/format";
import { TRASH_NAME } from "@/lib/utils/platform";

const STEPS: Record<ArchiveProgress["step"], string> = {
  zipping: "Zipping",
  checking: "Checking the zip",
  trashing: `Moving the project to the ${TRASH_NAME}`,
};

export interface ArchiveRunningProps {
  name: string;
  zip: boolean;
  progress: ArchiveProgress | null;
  onCancel: () => void;
}

/** While a project is moved or zipped. It can't be closed; Cancel works until the zip is checked. */
export function ArchiveRunning({ name, zip, progress, onCancel }: ArchiveRunningProps) {
  const percent =
    progress && progress.totalBytes > 0
      ? Math.round((progress.doneBytes / progress.totalBytes) * 100)
      : 0;
  const canCancel = zip && progress?.step !== "trashing";
  return (
    <Dialog open>
      <DialogContent
        className="sm:max-w-105"
        showCloseButton={false}
        onEscapeKeyDown={(event) => {
          event.preventDefault();
        }}
        onInteractOutside={(event) => {
          event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle className="text-title">Archiving {name}</DialogTitle>
          <DialogDescription className="text-small">
            {zip ? "Nothing changes in the project until the zip is checked." : "Moving…"}
          </DialogDescription>
        </DialogHeader>
        {zip ? (
          <div className="flex flex-col gap-1.5 text-small" role="status">
            <span>
              {progress ? STEPS[progress.step] : "Getting ready"}…{" "}
              {progress ? (
                <span className="text-muted-foreground tabular-nums">
                  {formatBytes(progress.doneBytes)} of {formatBytes(progress.totalBytes)}
                </span>
              ) : null}
            </span>
            <Progress value={percent} aria-label="Archiving" />
          </div>
        ) : null}
        {canCancel ? (
          <div className="flex justify-end">
            <Button variant="outline" size="sm" onClick={onCancel}>
              <Square aria-hidden />
              Cancel
            </Button>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
