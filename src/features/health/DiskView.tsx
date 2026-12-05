import { useLayoutEffect, useRef } from "react";
import { viewSizeRows, type SizeRow, type SizeSort, type SizeView } from "@/core/health/sizes";
import { nextSort } from "@/core/health/sorting";
import type { Project } from "@/core/types";
import { DiskToolbar } from "./DiskToolbar";
import { SizeTable } from "./SizeTable";

export interface DiskViewProps {
  rows: readonly SizeRow<Project>[];
  view: SizeView;
  onViewChange: (view: SizeView) => void;
  busy: boolean;
  onMeasure: (project: Project) => void;
  onReveal: (project: Project) => void;
}

/** Names start A to Z; sizes and dates start with the largest and newest. */
const startsDescending = (sort: SizeSort) => sort !== "name";

/** The Disk view: every project with its size, to search, filter and sort. */
export function DiskView({ rows, view, onViewChange, busy, onMeasure, onReveal }: DiskViewProps) {
  const shown = viewSizeRows(rows, view);
  const scroller = useRef<HTMLDivElement>(null);
  const scrolled = useRef(0);
  // Measuring one project moves it to its place, and the browser would jump to the top.
  // Keep where the user was, so they can go on with the next one.
  const order = shown.map((row) => row.project.id).join("\n");
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element && element.scrollTop !== scrolled.current) element.scrollTop = scrolled.current;
  }, [order, busy]);

  return (
    <>
      <DiskToolbar view={view} onChange={onViewChange} shown={shown.length} total={rows.length} />
      <div
        ref={scroller}
        className="min-h-0 flex-1 overflow-y-auto"
        onScroll={(event) => {
          scrolled.current = event.currentTarget.scrollTop;
        }}
      >
        <p className="px-4 pt-3 pb-2 text-caption text-muted-foreground">
          Sizes of the files, without links. Build folders can be created again by building the
          project. Nothing is changed here.
        </p>
        {shown.length === 0 ? (
          <p className="px-4 py-6 text-center text-small text-muted-foreground">
            No projects match.
          </p>
        ) : (
          <SizeTable
            rows={shown}
            sort={view.sort}
            descending={view.descending}
            onSort={(sort) => {
              onViewChange({ ...view, ...nextSort(view, sort, startsDescending) });
            }}
            busy={busy}
            onMeasure={(project) => {
              // Also here, in case the last scroll event hasn't arrived yet.
              scrolled.current = scroller.current?.scrollTop ?? scrolled.current;
              onMeasure(project);
            }}
            onReveal={onReveal}
          />
        )}
      </div>
    </>
  );
}
