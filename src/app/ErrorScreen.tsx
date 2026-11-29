import { Check, Copy, RotateCcw, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { formatErrorDetails } from "@/lib/ipc/errors";

export interface ErrorScreenProps {
  error: unknown;
  reset?: () => void;
}

/** Recoverable full-screen error (SPEC-phase-1.md §1: global error boundary). */
export function ErrorScreen({ error, reset }: ErrorScreenProps) {
  const [copied, setCopied] = useState(false);
  const details = formatErrorDetails(error);

  const copy = async () => {
    await navigator.clipboard.writeText(details);
    setCopied(true);
    window.setTimeout(() => {
      setCopied(false);
    }, 1500);
  };

  return (
    <div role="alert" className="flex h-full items-center justify-center p-6">
      <div className="flex w-full max-w-lg flex-col gap-4 rounded-lg border p-5">
        <div className="flex items-center gap-2">
          <TriangleAlert className="size-4 text-destructive" aria-hidden />
          <h1 className="text-title">Something went wrong</h1>
        </div>
        <p className="text-body text-muted-foreground">
          DevLab hit an unexpected error. Your data is safe. Try again, and copy the details if it
          keeps happening.
        </p>
        <pre className="max-h-48 overflow-auto rounded-md bg-muted p-3 font-mono text-small whitespace-pre-wrap">
          {details}
        </pre>
        <div className="flex justify-end gap-1.5">
          <Button variant="outline" onClick={() => void copy()}>
            {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
            {copied ? "Copied" : "Copy details"}
          </Button>
          <Button
            onClick={() => {
              if (reset) reset();
              else window.location.reload();
            }}
          >
            <RotateCcw aria-hidden />
            Try again
          </Button>
        </div>
      </div>
    </div>
  );
}
