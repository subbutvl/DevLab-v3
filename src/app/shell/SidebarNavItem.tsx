import { Link, type LinkProps } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";
import { sidebarItemActiveClass, sidebarItemClass } from "@/components/common/sidebarItem";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export interface SidebarNavItemProps {
  icon: LucideIcon;
  label: string;
  collapsed: boolean;
  /** Where the item links to. Omit (and set `disabledReason`) for a disabled item. */
  link?: Pick<LinkProps, "to" | "params">;
  /** Tooltip on disabled items, e.g. "Phase 3". */
  disabledReason?: string;
}

export function SidebarNavItem({
  icon: Icon,
  label,
  collapsed,
  link,
  disabledReason,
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
      className={cn(sidebarItemClass, collapsed && "justify-center px-0")}
      activeProps={{
        className: sidebarItemActiveClass,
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
        sidebarItemClass,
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
