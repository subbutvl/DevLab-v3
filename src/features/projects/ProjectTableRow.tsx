import { FlexRender, type Row } from "@tanstack/react-table";
import { Ellipsis, Loader2 } from "lucide-react";
import { memo, type MouseEvent } from "react";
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
import { FavoriteButton } from "./FavoriteButton";
import type { createProjectColumns, projectTableFeatures } from "./projectColumns";
import { ProjectMenuItems, type ProjectActions } from "./ProjectMenuItems";
import { RowActions } from "./RowActions";
import type { RowHandlers } from "./useRowHandlers";

export interface ProjectTableRowProps {
  row: Row<typeof projectTableFeatures, Project>;
  /** Not used here, but when they change, the cells have to be rendered again. */
  columns: ReturnType<typeof createProjectColumns>;
  /** 0-based position in the filtered, sorted list. */
  index: number;
  /** Distance from the first row, in px. */
  top: number;
  gridTemplateColumns: string;
  /** Every selected project, if this one is selected. */
  selection: Project[] | null;
  refreshing: boolean;
  /** The one row in the tab order. */
  active: boolean;
  actions: ProjectActions;
  handlers: RowHandlers;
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

/**
 * Rows are slow to render because of their menus and tooltips. `memo` skips the ones that
 * didn't change, which keeps scrolling smooth, so every prop has to stay the same meanwhile.
 */
export const ProjectTableRow = memo(function ProjectTableRow(props: ProjectTableRowProps) {
  const { row, index, top, gridTemplateColumns, selection, refreshing, active } = props;
  const { actions, handlers } = props;
  const project = row.original;
  const selected = selection !== null;
  const targets = selection ?? [project];
  const tabIndex = active ? 0 : -1;
  const toggle = () => {
    handlers.toggle(project);
  };

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          role="row"
          aria-rowindex={index + 2} // the header is row 1
          aria-selected={selected}
          data-index={index}
          tabIndex={tabIndex}
          style={{ gridTemplateColumns, transform: `translateY(${String(top)}px)` }}
          className={cn(
            "group absolute inset-x-0 top-0 grid h-9 cursor-pointer items-center border-b text-body outline-none hover:bg-muted/60 focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset",
            selected && "bg-muted",
          )}
          onFocus={() => {
            handlers.activate(project);
          }}
          onKeyDown={(event) => {
            handlers.keyDown(event, project, index);
          }}
          onClick={(event) => {
            if (!isRowClick(event)) return;
            if (event.ctrlKey || event.metaKey) toggle();
            else if (!event.shiftKey && !event.altKey) handlers.open(project);
          }}
        >
          <div role="gridcell" className="flex justify-center">
            <Checkbox
              tabIndex={tabIndex}
              aria-label={`Select ${project.name}`}
              checked={selected}
              onCheckedChange={toggle}
            />
          </div>
          {row.getVisibleCells().map((cell) =>
            cell.column.id === "favorite" ? (
              <div key={cell.id} role="gridcell" className="flex justify-center">
                <FavoriteButton
                  project={project}
                  tabIndex={tabIndex}
                  onToggle={() => {
                    actions.setFlag([project], "favorite", !project.favorite);
                  }}
                />
              </div>
            ) : (
              <div
                key={cell.id}
                role="gridcell"
                className="flex min-w-0 items-center px-2 text-small"
              >
                <FlexRender cell={cell} />
              </div>
            ),
          )}
          {/* Stays visible when the table scrolls sideways. The solid background hides the
              cells underneath; the inner one repeats the row's color. */}
          <div role="gridcell" className="sticky right-0 h-full bg-background">
            <div className="flex h-full items-center justify-center group-hover:bg-muted/60 group-aria-selected:bg-muted">
              <RowActions project={project} actions={actions} tabIndex={tabIndex} />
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
});
