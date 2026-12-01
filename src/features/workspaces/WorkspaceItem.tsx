import { Ellipsis } from "lucide-react";
import { useState } from "react";
import { contextMenuParts, dropdownMenuParts, type MenuParts } from "@/components/common/menuParts";
import { sidebarItemActiveClass, sidebarItemClass } from "@/components/common/sidebarItem";
import { WorkspaceDot } from "@/components/common/WorkspaceDot";
import { Button } from "@/components/ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { WorkspaceWithCount } from "@/db/workspaces";
import { cn } from "@/lib/utils";

/** Our own type, so dragging files or text over the list does nothing. */
const DRAG_TYPE = "application/x-devlab-workspace";

export interface WorkspaceItemProps {
  workspace: WorkspaceWithCount;
  active: boolean;
  collapsed: boolean;
  isFirst: boolean;
  isLast: boolean;
  onSelect: () => void;
  onEdit: () => void;
  /** -1 = up, 1 = down. The keyboard alternative to dragging. */
  onMove: (step: -1 | 1) => void;
  /** Another workspace was dropped on this one. */
  onDropWorkspace: (draggedId: string) => void;
  onDelete: () => void;
}

export function WorkspaceItem(props: WorkspaceItemProps) {
  const { workspace, active, collapsed, isFirst, isLast } = props;
  const [dropTarget, setDropTarget] = useState(false);

  const actions = ({ Item, Separator }: MenuParts) => (
    <>
      <Item onSelect={props.onEdit}>Rename or change color…</Item>
      <Item
        disabled={isFirst}
        onSelect={() => {
          props.onMove(-1);
        }}
      >
        Move up
      </Item>
      <Item
        disabled={isLast}
        onSelect={() => {
          props.onMove(1);
        }}
      >
        Move down
      </Item>
      <Separator />
      <Item variant="destructive" disabled={isFirst && isLast} onSelect={props.onDelete}>
        {isFirst && isLast ? "Delete (the only workspace)" : "Delete…"}
      </Item>
    </>
  );

  const selectButton = (
    <button
      type="button"
      aria-current={active ? "true" : undefined}
      // Otherwise, its name is the text that can be seen.
      aria-label={
        collapsed ? `${workspace.name} ${String(workspace.projectCount)} projects` : undefined
      }
      onClick={props.onSelect}
      className={cn(
        sidebarItemClass,
        "min-w-0 flex-1",
        active && sidebarItemActiveClass,
        collapsed && "justify-center px-0",
      )}
    >
      <WorkspaceDot color={workspace.color} className={collapsed ? "size-2.5" : "mx-1"} />
      {collapsed ? null : (
        <>
          <span className="min-w-0 flex-1 truncate text-left">{workspace.name}</span>
          <span className="text-micro text-muted-foreground tabular-nums">
            {workspace.projectCount}
            <span className="sr-only"> projects</span>
          </span>
        </>
      )}
    </button>
  );

  if (collapsed) {
    return (
      <li>
        <Tooltip>
          <TooltipTrigger asChild>{selectButton}</TooltipTrigger>
          <TooltipContent side="right">{workspace.name}</TooltipContent>
        </Tooltip>
      </li>
    );
  }

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <li
          draggable
          className={cn("flex items-center rounded-md", dropTarget && "ring-1 ring-sidebar-ring")}
          onDragStart={(event) => {
            event.dataTransfer.setData(DRAG_TYPE, workspace.id);
            event.dataTransfer.effectAllowed = "move";
          }}
          onDragOver={(event) => {
            if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
            event.preventDefault(); // allows the drop
            setDropTarget(true);
          }}
          onDragLeave={() => {
            setDropTarget(false);
          }}
          onDrop={(event) => {
            setDropTarget(false);
            const draggedId = event.dataTransfer.getData(DRAG_TYPE);
            if (!draggedId) return;
            event.preventDefault();
            props.onDropWorkspace(draggedId);
          }}
        >
          {selectButton}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                title="Workspace actions"
                aria-label={`Actions for ${workspace.name}`}
              >
                <Ellipsis aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">{actions(dropdownMenuParts)}</DropdownMenuContent>
          </DropdownMenu>
        </li>
      </ContextMenuTrigger>
      <ContextMenuContent>{actions(contextMenuParts)}</ContextMenuContent>
    </ContextMenu>
  );
}
