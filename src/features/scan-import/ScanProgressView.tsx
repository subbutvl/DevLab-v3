import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import type { ScanProgress } from "@/lib/ipc/scan";
import { pluralize } from "@/lib/utils/format";

export type ScanProgressViewProps =
  | { phase: "scanning"; progress: ScanProgress | null; onCancel: () => void }
  | { phase: "detecting" | "activity"; done: number; total: number };

const TITLES = {
  scanning: "Scanning folders…",
  detecting: "Detecting stacks…",
  activity: "Checking git and activity…",
} as const;

export function ScanProgressView(props: ScanProgressViewProps) {
  const scanning = props.phase === "scanning";
  const percent = scanning ? null : props.total === 0 ? 100 : (props.done / props.total) * 100;

  let detail: string;
  if (scanning) {
    const { progress } = props;
    detail = progress
      ? `${pluralize(progress.dirsVisited, "folder")} visited · ${pluralize(progress.candidatesFound, "project")} found` +
        (progress.rootCount > 1
          ? ` · root ${String(progress.rootIndex + 1)} of ${String(progress.rootCount)}`
          : "")
      : "Starting…";
  } else {
    detail = `Reading project ${String(Math.min(props.done + 1, props.total))} of ${String(props.total)}`;
  }

  return (
    <div className="flex flex-col gap-3" aria-live="polite">
      <div className="flex items-center gap-2">
        <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden />
        <h2 className="text-title">{TITLES[props.phase]}</h2>
      </div>
      {percent === null ? (
        <div
          role="progressbar"
          aria-label="Scanning"
          className="h-2 w-full overflow-hidden rounded-full bg-muted"
        >
          <div className="h-full w-1/3 animate-pulse rounded-full bg-primary/60" />
        </div>
      ) : (
        <Progress value={percent} aria-label={TITLES[props.phase]} />
      )}
      <p className="text-small text-muted-foreground tabular-nums">{detail}</p>
      {scanning ? (
        <div>
          <Button variant="outline" onClick={props.onCancel}>
            Cancel
          </Button>
        </div>
      ) : null}
    </div>
  );
}
