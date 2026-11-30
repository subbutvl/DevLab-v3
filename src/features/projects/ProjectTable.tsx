import { useTable } from "@tanstack/react-table";
import { defaultRangeExtractor, useVirtualizer, type Range } from "@tanstack/react-virtual";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import {
  PROJECT_COLUMNS,
  type ProjectColumnId,
  type ProjectSort,
  type ProjectSortKey,
} from "@/core/projects/view";
import type { Project } from "@/core/types";
import {
  COLUMN_WIDTHS,
  createProjectColumns,
  projectTableFeatures,
  type ProjectColumnsInput,
} from "./projectColumns";
import { HeaderCell } from "./HeaderCell";
import type { ProjectActions } from "./ProjectMenuItems";
import { ProjectTableRow } from "./ProjectTableRow";
import { useRowHandlers } from "./useRowHandlers";

const ROW_HEIGHT = 36;
const HEADER_HEIGHT = 32;
const CHECKBOX_WIDTH = 40;
/** Three buttons and the ⋯ menu. */
const ACTIONS_WIDTH = 112;

export interface ProjectTableProps extends ProjectColumnsInput {
  /** Filtered and sorted. Never empty. */
  projects: Project[];
  visibleColumns: readonly ProjectColumnId[];
  sort: ProjectSort;
  onSortBy: (key: ProjectSortKey) => void;
  selected: ReadonlySet<string>;
  onSelectedChange: (selected: ReadonlySet<string>) => void;
  actions: ProjectActions;
  /** Opens a project's details. */
  onOpen: (project: Project) => void;
  /** Scrolled to and focused at first, when coming back from its details. */
  returnToId: string | null;
  /** Projects being refreshed; their rows show a spinner. */
  refreshing: ReadonlySet<string>;
}

/** The virtualized project grid (SPEC-phase-1.md §4). */
export function ProjectTable(props: ProjectTableProps) {
  const { projects, visibleColumns, selected, onSelectedChange } = props;
  const { workspaces, rootPaths, statusOf, formatDate } = props;
  const scroller = useRef<HTMLDivElement>(null);
  const [activeId, setActiveId] = useState(props.returnToId);
  /** Set when a key moved the active row: focus it once it is rendered. */
  const focusPending = useRef(props.returnToId !== null);
  const scrollPending = useRef(props.returnToId !== null);

  const columns = useMemo(
    () => createProjectColumns({ workspaces, rootPaths, statusOf, formatDate }),
    [workspaces, rootPaths, statusOf, formatDate],
  );
  const columnVisibility = useMemo(
    () => Object.fromEntries(PROJECT_COLUMNS.map((id) => [id, visibleColumns.includes(id)])),
    [visibleColumns],
  );
  const table = useTable({
    features: projectTableFeatures,
    columns,
    data: projects,
    getRowId: (project) => project.id,
    state: { columnVisibility },
  });
  const rows = table.getRowModel().rows;

  // Falls back to the first row when the active one was filtered out.
  const activeIndex = Math.max(
    0,
    projects.findIndex((project) => project.id === activeId),
  );

  // Always render the active row, so scrolling away doesn't lose keyboard focus.
  const rangeExtractor = useCallback(
    (range: Range) =>
      [...new Set([...defaultRangeExtractor(range), activeIndex])]
        .filter((index) => index < range.count)
        .sort((a, b) => a - b),
    [activeIndex],
  );
  // eslint-disable-next-line react-hooks/incompatible-library -- React Compiler isn't used
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    getItemKey: (index) => rows[index]?.id ?? index,
    overscan: 8,
    scrollMargin: HEADER_HEIGHT,
    scrollPaddingStart: HEADER_HEIGHT, // keeps rows clear of the sticky header
    rangeExtractor,
  });

  // Runs after every render: at first, the virtualizer hasn't rendered any rows.
  useLayoutEffect(() => {
    if (!focusPending.current) return;
    const row = scroller.current?.querySelector<HTMLElement>(
      `[data-index="${String(activeIndex)}"]`,
    );
    if (!row) return;
    focusPending.current = false;
    if (scrollPending.current) {
      scrollPending.current = false;
      virtualizer.scrollToIndex(activeIndex, { align: "center" });
    }
    row.focus({ preventScroll: true });
  });

  const moveTo = useCallback(
    (index: number) => {
      const next = Math.min(Math.max(index, 0), projects.length - 1);
      const project = projects[next];
      if (!project || next === activeIndex) return;
      focusPending.current = true;
      setActiveId(project.id);
      virtualizer.scrollToIndex(next);
    },
    [projects, activeIndex, virtualizer],
  );
  const handlers = useRowHandlers({
    projects,
    selected,
    onSelectedChange,
    onActivate: setActiveId,
    onOpen: props.onOpen,
    moveTo,
  });

  const selectedProjects = useMemo(
    () => projects.filter((project) => selected.has(project.id)),
    [projects, selected],
  );
  const allSelected = selectedProjects.length === projects.length;
  const shown = PROJECT_COLUMNS.filter((id) => visibleColumns.includes(id));
  const gridTemplateColumns = [
    `${String(CHECKBOX_WIDTH)}px`,
    ...shown.map((id) => {
      const { min, grow } = COLUMN_WIDTHS[id];
      return `minmax(${String(min)}px, ${grow > 0 ? `${String(grow)}fr` : `${String(min)}px`})`;
    }),
    `${String(ACTIONS_WIDTH)}px`,
  ].join(" ");
  const minWidth = shown.reduce(
    (sum, id) => sum + COLUMN_WIDTHS[id].min,
    CHECKBOX_WIDTH + ACTIONS_WIDTH,
  );

  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-auto">
      <div
        role="grid"
        aria-label="Projects"
        aria-multiselectable
        aria-rowcount={projects.length + 1}
        style={{ minWidth }}
      >
        <div
          role="row"
          aria-rowindex={1}
          className="sticky top-0 z-10 grid h-8 items-center border-b bg-background/95 text-caption font-medium tracking-[0.05em] text-muted-foreground uppercase backdrop-blur"
          style={{ gridTemplateColumns }}
        >
          <div role="columnheader" aria-label="Selection" className="flex justify-center">
            <Checkbox
              aria-label="Select all projects"
              checked={allSelected || (selectedProjects.length > 0 ? "indeterminate" : false)}
              onCheckedChange={() => {
                onSelectedChange(
                  allSelected ? new Set() : new Set(projects.map((project) => project.id)),
                );
              }}
            />
          </div>
          {shown.map((id) => (
            <HeaderCell key={id} id={id} sort={props.sort} onSortBy={props.onSortBy} />
          ))}
          <div
            role="columnheader"
            aria-label="Actions"
            className="sticky right-0 h-full bg-background"
          />
        </div>

        <div role="rowgroup" className="relative" style={{ height: virtualizer.getTotalSize() }}>
          {virtualizer.getVirtualItems().map((item) => {
            const row = rows[item.index];
            if (!row) return null;
            const isSelected = selected.has(row.id);
            return (
              <ProjectTableRow
                key={row.id}
                row={row}
                columns={columns}
                index={item.index}
                top={item.start - HEADER_HEIGHT}
                gridTemplateColumns={gridTemplateColumns}
                selection={isSelected ? selectedProjects : null}
                refreshing={props.refreshing.has(row.id)}
                active={item.index === activeIndex}
                actions={props.actions}
                handlers={handlers}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
