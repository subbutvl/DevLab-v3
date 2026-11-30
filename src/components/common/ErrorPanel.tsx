import { RotateCcw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface ErrorPanelProps {
  title: string;
  error: Error;
  onRetry: () => void;
}

/** Inline error with a retry button, shown inside the panel that failed. */
export function ErrorPanel({ title, error, onRetry }: ErrorPanelProps) {
  return (
    <div
      role="alert"
      className="m-4 flex items-center gap-3 rounded-md border border-destructive/40 bg-destructive/5 p-3"
    >
      <TriangleAlert className="size-4 shrink-0 text-destructive" aria-hidden />
      <p className="flex-1 text-small">
        {title}: {error.message}
      </p>
      <Button variant="outline" size="xs" onClick={onRetry}>
        <RotateCcw aria-hidden />
        Retry
      </Button>
    </div>
  );
}
