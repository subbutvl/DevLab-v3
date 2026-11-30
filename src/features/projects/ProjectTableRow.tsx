import { Ellipsis, Loader2 } from "lucide-react";
import type { CSSProperties, KeyboardEvent, MouseEvent, ReactNode } from "react";
import { contextMenuParts, dropdownMenuParts } from "@/components/common/menuParts";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Project } from "@/core/types";
import { cn } from "@/lib/utils";
import { ProjectMenuItems, type ProjectActions } from "./ProjectMenuItems";

export interface ProjectTableRowProps {
  project: Project;
  /** 0-based position in the filtered, sorted list. */
  index: number;
  selected: boolean;
  refreshing: boolean;
  /** The one row in the tab order. */
  active: boolean;
  targets: Project[];
  actions: ProjectActions;
  style: CSSProperties;
  onActivate: () => void;
  onToggle: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  /** The data cells. */
  children: ReactNode;
}

/** Clicks on a control inside the row, or in a menu rendered elsewhere, aren't row clicks. */
function isRowClick(event: MouseEvent<HTMLDivElement>): boolean {
  const { target, currentTarget } = event;
  return (
    target instanceof Element &&
    currentTarget.contains(target) &&
    target.closest("button, a, input") === null
  );
}

export function ProjectTableRow(props: ProjectTableRowProps) {
  const { project, index, selected, refreshing, active, actions, targets } = props;
  const tabIndex = active ? 0 : -1;

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          role="row"
          aria-rowindex={index + 2} // the header is row 1
          aria-selected={selected}
          data-index={index}
          tabIndex={tabIndex}
          style={props.style}
          className={cn(
            "absolute inset-x-0 top-0 grid h-9 items-center border-b text-body outline-none hover:bg-muted/60 focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset",
            selected && "bg-muted",
          )}
          onFocus={props.onActivate}
          onKeyDown={props.onKeyDown}
          onClick={(event) => {
            if (isRowClick(event) && (event.ctrlKey || event.metaKey)) props.onToggle();
          }}
        >
          <div role="gridcell" className="flex justify-center">
            <Checkbox
              tabIndex={tabIndex}
              aria-label={`Select ${project.name}`}
              checked={selected}
              onCheckedChange={props.onToggle}
            />
          </div>
          {props.children}
          <div role="gridcell" className="flex justify-center">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  tabIndex={tabIndex}
                  title="More actions"
                  aria-label={`Actions for ${project.name}`}
                  aria-busy={refreshing}
                >
                  {refreshing ? (
                    <Loader2 className="animate-spin" aria-hidden />
                  ) : (
                    <Ellipsis aria-hidden />
                  )}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <ProjectMenuItems
                  parts={dropdownMenuParts}
                  project={project}
                  targets={targets}
                  actions={actions}
                />
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ProjectMenuItems
          parts={contextMenuParts}
          project={project}
          targets={targets}
          actions={actions}
        />
      </ContextMenuContent>
    </ContextMenu>
  );
}
