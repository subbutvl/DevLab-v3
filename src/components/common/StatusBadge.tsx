import type { ProjectStatus } from "@/core/activity/status";
import { cn } from "@/lib/utils";
import { STATUS_LABELS } from "./statusLabels";

/** Full class names, so Tailwind can find them. */
const DOT_CLASS: Record<ProjectStatus, string> = {
  active: "bg-emerald-500",
  recent: "bg-sky-500",
  dormant: "bg-amber-500",
  stale: "bg-orange-500",
};

export interface StatusBadgeProps {
  status: ProjectStatus;
}

export function StatusBadge({ status }: StatusBadgeProps) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className={cn("size-2 shrink-0 rounded-full", DOT_CLASS[status])} />
      {STATUS_LABELS[status]}
    </span>
  );
}
