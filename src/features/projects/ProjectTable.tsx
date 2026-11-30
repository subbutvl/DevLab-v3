import { useTable } from "@tanstack/react-table";
import { defaultRangeExtractor, useVirtualizer, type Range } from "@tanstack/react-virtual";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import {
  PROJECT_COLUMNS,
  PROJECT_SORT_KEYS,
  type ProjectColumnId,
  type ProjectSort,
  type ProjectSortKey,
} from "@/core/projects/view";
import type { Project } from "@/core/types";
import {
  COLUMN_LABELS,
  COLUMN_WIDTHS,
  createProjectColumns,
  projectTableFeatures,
  type ProjectColumnsInput,
} from "./projectColumns";
import type { ProjectActions } from "./ProjectMenuItems";
import { ProjectTableRow } from "./ProjectTableRow";

const ROW_HEIGHT = 36;
const HEADER_HEIGHT = 32;
const CHECKBOX_WIDTH = 40;
/** Three buttons and the ⋯ menu. */
const ACTIONS_WIDTH = 112;
const PAGE_ROWS = 10;

export interface ProjectTableProps extends ProjectColumnsInput {
  /** Filtered and sorted. Never empty. */
  projects: Project[];
  visibleColumns: readonly ProjectColumnId[];
  sort: ProjectSort;
  onSortBy: (key: ProjectSortKey) => void;
  selected: ReadonlySet<string>;
  onSelectedChange: (selected: ReadonlySet<string>) => void;
  actions: ProjectActions;
  /** Projects being refreshed; their rows show a spinner. */
  refreshing: ReadonlySet<string>;
}

/** The virtualized project grid (SPEC-phase-1.md §4). */
export function ProjectTable(props: ProjectTableProps) {
  const { projects, visibleColumns, selected, onSelectedChange } = props;
  const { workspaces, rootPaths, statusOf, formatDate } = props;
  const scroller = useRef<HTMLDivElement>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  /** Set when a key moved the active row: focus it once it is rendered. */
  const focusPending = useRef(false);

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

  useLayoutEffect(() => {
    if (!focusPending.current) return;
    focusPending.current = false;
    scroller.current
      ?.querySelector<HTMLElement>(`[data-index="${String(activeIndex)}"]`)
      ?.focus({ preventScroll: true });
  }, [activeIndex]);

  const moveTo = (index: number) => {
    const next = Math.min(Math.max(index, 0), projects.length - 1);
    const project = projects[next];
    if (!project || next === activeIndex) return;
    focusPending.current = true;
    setActiveId(project.id);
    virtualizer.scrollToIndex(next);
  };

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    onSelectedChange(next);
  };

  const onRowKeyDown = (event: KeyboardEvent<HTMLDivElement>, project: Project, index: number) => {
    if (event.target !== event.currentTarget) return; // a control inside the row, or its menu
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
      onSelectedChange(new Set(projects.map((item) => item.id)));
    } else if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    } else if (event.key === "ArrowDown") moveTo(index + 1);
    else if (event.key === "ArrowUp") moveTo(index - 1);
    else if (event.key === "PageDown") moveTo(index + PAGE_ROWS);
    else if (event.key === "PageUp") moveTo(index - PAGE_ROWS);
    else if (event.key === "Home") moveTo(0);
    else if (event.key === "End") moveTo(projects.length - 1);
    else if (event.key === " ") toggle(project.id);
    else if (event.key === "Escape" && selected.size > 0) onSelectedChange(new Set());
    else return;
    event.preventDefault();
  };

  const selectedProjects = projects.filter((project) => selected.has(project.id));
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
            const project = row.original;
            const isSelected = selected.has(project.id);
            return (
              <ProjectTableRow
                key={row.id}
                project={project}
                index={item.index}
                selected={isSelected}
                refreshing={props.refreshing.has(project.id)}
                active={item.index === activeIndex}
                targets={isSelected ? selectedProjects : [project]}
                actions={props.actions}
                style={{
                  gridTemplateColumns,
                  transform: `translateY(${String(item.start - HEADER_HEIGHT)}px)`,
                }}
                onActivate={() => {
                  setActiveId(project.id);
                }}
                onToggle={() => {
                  toggle(project.id);
                }}
                onKeyDown={(event) => {
                  onRowKeyDown(event, project, item.index);
                }}
              >
                {row.getVisibleCells().map((cell) => (
                  <div
                    key={cell.id}
                    role="gridcell"
                    className="flex min-w-0 items-center px-2 text-small"
                  >
                    <table.FlexRender cell={cell} />
                  </div>
                ))}
              </ProjectTableRow>
            );
          })}
        </div>
      </div>
    </div>
  );
}

interface HeaderCellProps {
  id: ProjectColumnId;
  sort: ProjectSort;
  onSortBy: (key: ProjectSortKey) => void;
}

function HeaderCell({ id, sort, onSortBy }: HeaderCellProps) {
  const sortKey = PROJECT_SORT_KEYS.find((key) => key === id);
  if (!sortKey) {
    return (
      <div role="columnheader" className="px-2">
        {COLUMN_LABELS[id]}
      </div>
    );
  }
  const isSorted = sort.key === sortKey;
  const Arrow = sort.desc ? ArrowDown : ArrowUp;
  return (
    <div
      role="columnheader"
      aria-sort={isSorted ? (sort.desc ? "descending" : "ascending") : "none"}
    >
      <button
        type="button"
        className="flex h-6 items-center gap-1 rounded px-2 tracking-[inherit] uppercase outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => {
          onSortBy(sortKey);
        }}
      >
        {COLUMN_LABELS[id]}
        {isSorted ? <Arrow className="size-3" aria-hidden /> : null}
      </button>
    </div>
  );
}
