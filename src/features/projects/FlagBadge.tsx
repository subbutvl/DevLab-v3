import { cn } from "@/lib/utils";

export interface FlagBadgeProps {
  label: string;
  tone: "info" | "warning";
}

export function FlagBadge({ label, tone }: FlagBadgeProps) {
  return (
    <span
      className={cn(
        "shrink-0 rounded px-1 py-px text-micro uppercase",
        tone === "info"
          ? "bg-sky-500/15 text-sky-600 dark:text-sky-400"
          : "bg-amber-500/15 text-amber-600 dark:text-amber-400",
      )}
    >
      {label}
    </span>
  );
}
