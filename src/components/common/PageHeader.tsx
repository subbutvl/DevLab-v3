import type { ReactNode } from "react";

export interface PageHeaderProps {
  title: string;
  meta?: ReactNode;
  actions?: ReactNode;
}

export function PageHeader({ title, meta, actions }: PageHeaderProps) {
  return (
    <header className="flex min-h-12 items-center justify-between gap-3 border-b px-4 py-2">
      <div className="flex min-w-0 items-baseline gap-3">
        <h1 className="truncate text-display">{title}</h1>
        {meta ? <div className="truncate text-small text-muted-foreground">{meta}</div> : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-1.5">{actions}</div> : null}
    </header>
  );
}
