import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  hint: string;
  /** At most one call to action (DESIGN-SYSTEM.md → Feedback). */
  action?: ReactNode;
}

export function EmptyState({ icon: Icon, title, hint, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-4 py-16 text-center">
      <div className="flex size-9 items-center justify-center rounded-md bg-muted text-muted-foreground">
        <Icon className="size-4" aria-hidden />
      </div>
      <div className="flex flex-col gap-1">
        <h2 className="text-title">{title}</h2>
        <p className="max-w-sm text-small text-muted-foreground">{hint}</p>
      </div>
      {action}
    </div>
  );
}
