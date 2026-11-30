import { isWorkspaceColor, type WorkspaceColor } from "@/core/workspaces";
import { cn } from "@/lib/utils";

/** Full class names, so Tailwind can find them. */
const DOT_CLASS: Record<WorkspaceColor, string> = {
  slate: "bg-slate-500",
  blue: "bg-blue-500",
  violet: "bg-violet-500",
  pink: "bg-pink-500",
  red: "bg-red-500",
  amber: "bg-amber-500",
  green: "bg-green-500",
  teal: "bg-teal-500",
};

export interface WorkspaceDotProps {
  color: string;
  className?: string;
}

/** Decorative: always shown next to the workspace name or inside a labeled control. */
export function WorkspaceDot({ color, className }: WorkspaceDotProps) {
  return (
    <span
      aria-hidden
      className={cn(
        "size-2 shrink-0 rounded-full",
        DOT_CLASS[isWorkspaceColor(color) ? color : "slate"],
        className,
      )}
    />
  );
}
