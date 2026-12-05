import { cn } from "@/lib/utils";

export interface FlagBadgeProps {
  label: string;
  tone: "info" | "warning" | "neutral";
  /** Why it's there. Shown on hover, and read by screen readers after the label. */
  description?: string;
}

export function FlagBadge({ label, tone, description }: FlagBadgeProps) {
  return (
    <span
      title={description}
      className={cn(
        "shrink-0 rounded px-1 py-px text-micro uppercase",
        tone === "info" && "bg-sky-500/15 text-sky-700 dark:text-sky-400",
        tone === "warning" && "bg-amber-500/15 text-amber-800 dark:text-amber-400",
        tone === "neutral" && "bg-muted text-muted-foreground",
      )}
    >
      {label}
      {description ? <span className="sr-only">: {description}</span> : null}
    </span>
  );
}
