import { Square } from "lucide-react";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { KEPT_LINES, type StoredRun } from "@/core/health/runs";
import { cn } from "@/lib/utils";
import { formatDateTime, formatDuration } from "@/lib/utils/format";
import { OUTCOME_TEXT, outcomeText } from "./runLabels";

export interface RunOutputProps {
  title: string;
  commandLine: string;
  lines: readonly string[];
  /** Null while it runs. */
  run: StoredRun | null;
  /** Only while it runs. It can't be closed then. */
  onStop?: () => void;
  onClose: () => void;
}

/** The output of a run, while it runs or as it was stored. */
export function RunOutput({ title, commandLine, lines, run, onStop, onClose }: RunOutputProps) {
  const running = run === null;
  const log = useRef<HTMLPreElement>(null);
  // Follows new lines, like a terminal.
  useEffect(() => {
    const element = log.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [lines.length]);
  const block = (event: Event) => {
    if (running) event.preventDefault();
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !running) onClose();
      }}
    >
      <DialogContent
        className="sm:max-w-180"
        showCloseButton={!running}
        onEscapeKeyDown={block}
        onInteractOutside={block}
      >
        <DialogHeader>
          <DialogTitle className="text-title">{title}</DialogTitle>
          <DialogDescription className="font-mono text-small break-all">
            {commandLine}
          </DialogDescription>
        </DialogHeader>
        <p role="status" className="text-small">
          {run === null ? (
            "Running…"
          ) : (
            <>
              <span className={cn("font-medium", OUTCOME_TEXT[run.outcome])}>
                {outcomeText(run)}
              </span>
              <span className="text-muted-foreground">
                {" "}
                · {formatDateTime(run.startedAt)}
                {run.durationMs === null ? "" : ` · ${formatDuration(run.durationMs)}`}
              </span>
            </>
          )}
        </p>
        <pre
          ref={log}
          role="log"
          aria-label="Output"
          tabIndex={0}
          className="h-80 overflow-auto rounded-md border bg-muted/40 p-2 font-mono text-caption break-all whitespace-pre-wrap"
        >
          {lines.length === 0 ? (
            <span className="text-muted-foreground">No output.</span>
          ) : (
            lines.join("\n")
          )}
        </pre>
        {run !== null && lines.length >= KEPT_LINES ? (
          <p className="text-caption text-muted-foreground">
            Only the last {KEPT_LINES} lines are kept.
          </p>
        ) : null}
        <DialogFooter>
          {running ? (
            <Button variant="outline" size="sm" onClick={onStop}>
              <Square aria-hidden />
              Stop
            </Button>
          ) : (
            <Button variant="outline" size="sm" onClick={onClose}>
              Close
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
