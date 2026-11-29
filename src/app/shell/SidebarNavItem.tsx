import { Link, type LinkProps } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

const itemClass =
  "flex h-7 w-full items-center gap-2 rounded-md px-2 text-body text-sidebar-foreground/80 transition-colors duration-150 ease-out outline-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring [&_svg]:size-4 [&_svg]:shrink-0";

export interface SidebarNavItemProps {
  icon: LucideIcon;
  label: string;
  collapsed: boolean;
  /** Where the item links to. Omit (and set `disabledReason`) for a disabled item. */
  link?: Pick<LinkProps, "to" | "params">;
  /** Tooltip on disabled items, e.g. "Phase 3". */
  disabledReason?: string;
  /** Highlight only on an exact path match. */
  exact?: boolean;
}

export function SidebarNavItem({
  icon: Icon,
  label,
  collapsed,
  link,
  disabledReason,
  exact = false,
}: SidebarNavItemProps) {
  const content = (
    <>
      <Icon aria-hidden />
      {collapsed ? null : <span className="truncate">{label}</span>}
    </>
  );

  const item = link ? (
    <Link
      {...link}
      aria-label={collapsed ? label : undefined}
      activeOptions={{ exact }}
      className={cn(itemClass, collapsed && "justify-center px-0")}
      activeProps={{
        className: "bg-sidebar-accent font-medium text-sidebar-accent-foreground",
        "aria-current": "page",
      }}
    >
      {content}
    </Link>
  ) : (
    <span
      role="link"
      aria-disabled="true"
      aria-label={`${label} (${disabledReason ?? "unavailable"})`}
      tabIndex={0}
      className={cn(
        itemClass,
        "cursor-default opacity-50 hover:bg-transparent",
        collapsed && "justify-center px-0",
      )}
    >
      {content}
    </span>
  );

  const tooltip = disabledReason ? `${label} · ${disabledReason}` : collapsed ? label : null;
  if (!tooltip) return item;

  return (
    <Tooltip>
      <TooltipTrigger asChild>{item}</TooltipTrigger>
      <TooltipContent side="right">{tooltip}</TooltipContent>
    </Tooltip>
  );
}
