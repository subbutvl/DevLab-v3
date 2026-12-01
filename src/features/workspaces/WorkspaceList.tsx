import { useLocation, useNavigate } from "@tanstack/react-router";
import { Layers, Plus } from "lucide-react";
import { useState } from "react";
import { sidebarItemActiveClass, sidebarItemClass } from "@/components/common/sidebarItem";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ALL_PROJECTS } from "@/core/projects/view";
import type { WorkspaceWithCount } from "@/db/workspaces";
import { cn } from "@/lib/utils";
import { DeleteWorkspaceDialog } from "./DeleteWorkspaceDialog";
import { useActiveWorkspace, useReorderWorkspaces, useWorkspaces } from "./queries";
import { WorkspaceDialog } from "./WorkspaceDialog";
import { WorkspaceItem } from "./WorkspaceItem";

type OpenDialog =
  { kind: "create" } | { kind: "edit" | "delete"; workspace: WorkspaceWithCount } | null;

export interface WorkspaceListProps {
  collapsed: boolean;
}

/** The sidebar's Workspaces section (SPEC-phase-1.md §1, §3). */
export function WorkspaceList({ collapsed }: WorkspaceListProps) {
  const navigate = useNavigate();
  const onProjects = useLocation({ select: (location) => location.pathname === "/projects" });
  const workspaces = useWorkspaces();
  const { active, setActive } = useActiveWorkspace();
  const reorder = useReorderWorkspaces();
  const [dialog, setDialog] = useState<OpenDialog>(null);

  const list = workspaces.data ?? [];
  const total = list.reduce((sum, workspace) => sum + workspace.projectCount, 0);
  const closeDialog = () => {
    setDialog(null);
  };

  const select = (id: string) => {
    setActive(id);
    void navigate({ to: "/projects" });
  };

  /** Moves a workspace to another position in the list. */
  const moveTo = (id: string, index: number) => {
    const moved = list.find((workspace) => workspace.id === id);
    if (!moved || index < 0 || index >= list.length || list[index]?.id === id) return;
    const next = list.filter((workspace) => workspace.id !== id);
    next.splice(index, 0, moved);
    reorder.mutate(next);
  };

  const allSelected = onProjects && active === ALL_PROJECTS;
  const allButton = (
    <button
      type="button"
      aria-current={allSelected ? "true" : undefined}
      // Otherwise, its name is the text that can be seen.
      aria-label={collapsed ? `All projects ${String(total)} projects` : undefined}
      onClick={() => {
        select(ALL_PROJECTS);
      }}
      className={cn(
        sidebarItemClass,
        allSelected && sidebarItemActiveClass,
        collapsed && "justify-center px-0",
      )}
    >
      <Layers aria-hidden />
      {collapsed ? null : (
        <>
          <span className="flex-1 text-left">All projects</span>
          <span className="mr-6 text-micro text-muted-foreground tabular-nums">
            {total}
            <span className="sr-only"> projects</span>
          </span>
        </>
      )}
    </button>
  );

  return (
    <section aria-label="Workspaces" className="mt-4 flex flex-col gap-0.5 px-2">
      {collapsed ? null : (
        <div className="flex items-center justify-between pb-1 pl-2">
          <h2 className="text-caption font-medium tracking-[0.05em] text-muted-foreground uppercase">
            Workspaces
          </h2>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="New workspace"
                onClick={() => {
                  setDialog({ kind: "create" });
                }}
              >
                <Plus aria-hidden />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">New workspace</TooltipContent>
          </Tooltip>
        </div>
      )}

      {collapsed ? (
        <Tooltip>
          <TooltipTrigger asChild>{allButton}</TooltipTrigger>
          <TooltipContent side="right">All projects</TooltipContent>
        </Tooltip>
      ) : (
        allButton
      )}

      {workspaces.isError ? (
        <div role="alert" className="flex flex-col items-start gap-1 px-2 text-small">
          {collapsed ? null : (
            <span className="text-destructive">
              Couldn't load workspaces: {workspaces.error.message}
            </span>
          )}
          <Button size="xs" variant="outline" onClick={() => void workspaces.refetch()}>
            Retry
          </Button>
        </div>
      ) : null}

      <ul className="flex flex-col gap-0.5">
        {list.map((workspace, index) => (
          <WorkspaceItem
            key={workspace.id}
            workspace={workspace}
            active={onProjects && active === workspace.id}
            collapsed={collapsed}
            isFirst={index === 0}
            isLast={index === list.length - 1}
            onSelect={() => {
              select(workspace.id);
            }}
            onEdit={() => {
              setDialog({ kind: "edit", workspace });
            }}
            onMove={(step) => {
              moveTo(workspace.id, index + step);
            }}
            onDropWorkspace={(draggedId) => {
              moveTo(draggedId, index);
            }}
            onDelete={() => {
              setDialog({ kind: "delete", workspace });
            }}
          />
        ))}
      </ul>

      {dialog?.kind === "create" ? (
        <WorkspaceDialog workspace={null} onClose={closeDialog} />
      ) : null}
      {dialog?.kind === "edit" ? (
        <WorkspaceDialog workspace={dialog.workspace} onClose={closeDialog} />
      ) : null}
      {dialog?.kind === "delete" ? (
        <DeleteWorkspaceDialog
          workspace={dialog.workspace}
          others={list.filter((workspace) => workspace.id !== dialog.workspace.id)}
          onClose={closeDialog}
        />
      ) : null}
    </section>
  );
}
