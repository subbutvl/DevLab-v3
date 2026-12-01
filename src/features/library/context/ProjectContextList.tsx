import { useMemo } from "react";
import type { ContextFile } from "@/core/context/find";
import type { DriftFile } from "@/core/kits/drift";
import { cn } from "@/lib/utils";
import { ITEM_TYPE_INFO } from "../itemTypes";
import { useRowList } from "../useRowList";
import { DRIFT_LABELS } from "./driftLabels";

const ROW_HEIGHT = 32;

export type ProjectContextRow =
  | { type: "heading"; label: string }
  | { type: "tracked"; key: string; item: DriftFile }
  | { type: "found"; key: string; file: ContextFile };

export interface ProjectContextListProps {
  rows: readonly ProjectContextRow[];
  selected: string | null;
  onSelect: (key: string) => void;
}

/** The tracked files with their state, then the other AI files of the project. */
export function ProjectContextList({ rows, selected, onSelect }: ProjectContextListProps) {
  const keys = useMemo(() => rows.map((row) => (row.type === "heading" ? null : row.key)), [rows]);
  const { scroller, virtualizer, active, handlers } = useRowList(keys, {
    rowHeight: ROW_HEIGHT,
    selected,
    onSelect,
  });
  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
      <div
        role="grid"
        aria-label="AI files"
        aria-rowcount={rows.length}
        className="relative"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map(({ index, start }) => {
          const row = rows[index];
          if (!row) return null;
          const position = {
            "data-index": index,
            "aria-rowindex": index + 1,
            style: { transform: `translateY(${String(start)}px)` },
          };
          if (row.type === "heading") {
            return (
              <div
                key={row.label}
                role="row"
                {...position}
                className="absolute inset-x-0 top-0 flex h-8 items-center px-3"
              >
                <span
                  role="rowheader"
                  className="text-caption font-medium tracking-wide text-muted-foreground uppercase"
                >
                  {row.label}
                </span>
              </div>
            );
          }
          const path = row.type === "tracked" ? row.item.file.targetPath : row.file.path;
          const state = row.type === "tracked" ? DRIFT_LABELS[row.item.state] : null;
          return (
            <div
              key={row.key}
              role="row"
              {...position}
              aria-selected={row.key === selected}
              tabIndex={index === active ? 0 : -1}
              className={cn(
                "absolute inset-x-0 top-0 flex h-8 cursor-pointer items-center gap-2 px-3 text-small outline-none hover:bg-muted/60 focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset",
                row.key === selected && "bg-muted",
              )}
              onFocus={() => {
                handlers.onFocus(row.key);
              }}
              onKeyDown={(event) => {
                handlers.onKeyDown(event, index);
              }}
              onClick={() => {
                handlers.onSelect(row.key);
              }}
            >
              <span role="gridcell" className="min-w-0 flex-1 truncate font-mono" title={path}>
                {path}
              </span>
              <span
                role="gridcell"
                className={cn(
                  "shrink-0 text-caption",
                  state?.warn ? "text-amber-800 dark:text-amber-400" : "text-muted-foreground",
                )}
              >
                {state
                  ? state.label
                  : row.type === "found"
                    ? ITEM_TYPE_INFO[row.file.type].label
                    : null}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
