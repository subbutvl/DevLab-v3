import { ChevronRight } from "lucide-react";
import { useId, type ReactNode } from "react";

export interface PanelProps {
  title: string;
  /** Shown at the right of the title. */
  meta?: ReactNode;
  children: ReactNode;
}

export function Panel({ title, meta, children }: PanelProps) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2 rounded-lg border p-3">
      <div className="flex min-h-5 items-center justify-between gap-2">
        <h2 id={id} className="text-title">
          {title}
        </h2>
        {meta}
      </div>
      {children}
    </section>
  );
}

/** A panel that starts closed. */
export function CollapsiblePanel({ title, meta, children }: PanelProps) {
  return (
    <details className="group rounded-lg border">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-lg p-3 outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <ChevronRight
          className="size-4 text-muted-foreground transition-transform group-open:rotate-90"
          aria-hidden
        />
        <h2 className="text-title">{title}</h2>
        <span className="text-small text-muted-foreground tabular-nums">{meta}</span>
      </summary>
      <div className="flex flex-col gap-3 px-3 pb-3">{children}</div>
    </details>
  );
}

export interface FactProps {
  label: string;
  children: ReactNode;
}

/** One row of a `<dl>`. */
export function Fact({ label, children }: FactProps) {
  return (
    <div className="flex min-h-6 items-center gap-2 text-small">
      <dt className="w-24 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="flex min-w-0 flex-1 items-center gap-1">{children}</dd>
    </div>
  );
}
