import {
  BookOpen,
  FolderKanban,
  HeartPulse,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ScanStatus } from "@/features/scan-import";
import { WorkspaceList } from "@/features/workspaces";
import { cn } from "@/lib/utils";
import { SidebarNavItem } from "./SidebarNavItem";
import { ThemeToggle } from "./ThemeToggle";

export interface SidebarProps {
  collapsed: boolean;
  /** Omitted when the window is too narrow and the sidebar is forced to icons. */
  onToggle?: () => void;
}

export function Sidebar({ collapsed, onToggle }: SidebarProps) {
  const toggleLabel = collapsed ? "Expand sidebar" : "Collapse sidebar";

  return (
    <aside
      aria-label="Sidebar"
      className={cn(
        "flex h-full shrink-0 flex-col border-r bg-sidebar text-sidebar-foreground transition-[width] duration-200 ease-out",
        collapsed ? "w-12" : "w-55",
      )}
    >
      <div className={cn("flex h-12 items-center gap-2 px-3", collapsed && "justify-center px-0")}>
        <img src="/devlab.svg" alt="" className="size-5" />
        {collapsed ? null : <span className="text-title">DevLab</span>}
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <nav aria-label="Main" className="flex flex-col gap-0.5 px-2">
          <SidebarNavItem
            icon={FolderKanban}
            label="Projects"
            collapsed={collapsed}
            link={{ to: "/projects" }}
          />
          <SidebarNavItem
            icon={BookOpen}
            label="Library"
            collapsed={collapsed}
            link={{ to: "/library" }}
          />
          <SidebarNavItem
            icon={HeartPulse}
            label="Health"
            collapsed={collapsed}
            link={{ to: "/health" }}
          />
          <SidebarNavItem
            icon={Settings}
            label="Settings"
            collapsed={collapsed}
            link={{ to: "/settings/$section", params: { section: "general" } }}
          />
        </nav>

        <WorkspaceList collapsed={collapsed} />
      </ScrollArea>

      <ScanStatus collapsed={collapsed} />
      <div
        className={cn(
          "flex items-center gap-1 border-t p-2",
          collapsed ? "flex-col" : "justify-between",
        )}
      >
        <ThemeToggle />
        {onToggle ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={toggleLabel} onClick={onToggle}>
                {collapsed ? <PanelLeftOpen aria-hidden /> : <PanelLeftClose aria-hidden />}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">{toggleLabel}</TooltipContent>
          </Tooltip>
        ) : null}
      </div>
    </aside>
  );
}
