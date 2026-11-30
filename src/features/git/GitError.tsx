import { TriangleAlert, X } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { AppError } from "@/lib/ipc/errors";

export interface GitErrorProps {
  error: Error;
  /** What failed, if the message doesn't say it. */
  title?: string;
  onClose: () => void;
  handOff: ReactNode;
}

/** A failed git action, with git's or the hook's output. */
export function GitError({ error, title, onClose, handOff }: GitErrorProps) {
  return (
    <div
      role="alert"
      className="flex flex-col gap-2 rounded-md border border-destructive/40 p-2 text-small"
    >
      <div className="flex items-start gap-2">
        <TriangleAlert className="size-4 shrink-0 text-destructive" aria-hidden />
        <p className="flex-1">
          {title ? <strong className="font-medium">{title}. </strong> : null}
          {error.message}
        </p>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          title="Close"
          aria-label="Close the error"
          onClick={onClose}
        >
          <X aria-hidden />
        </Button>
      </div>
      {error instanceof AppError && error.detail ? (
        <pre
          tabIndex={0}
          aria-label="Output"
          className="max-h-32 overflow-auto rounded bg-muted/40 p-2 font-mono text-caption whitespace-pre-wrap"
        >
          {error.detail}
        </pre>
      ) : null}
      {handOff}
    </div>
  );
}
