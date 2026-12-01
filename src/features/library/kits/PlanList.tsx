import { useCallback, useMemo } from "react";
import type { Choice, PlanFile } from "@/core/kits/plan";
import { cn } from "@/lib/utils";
import { useRowList } from "../useRowList";

const ROW_HEIGHT = 32;

/** What will happen with a file. */
function describe(file: PlanFile, choice: Choice | null): { label: string; warn: boolean } {
  if (file.status === "blocked") return { label: "Can't be applied", warn: true };
  if (choice === null) return { label: "Needs a choice", warn: true };
  if (choice.type === "skip") return { label: "Skip", warn: false };
  if (file.status === "new") return { label: "New", warn: false };
  if (file.status === "same") return { label: "Same already", warn: false };
  return { label: choice.type === "merge" ? "Merge" : "Overwrite", warn: false };
}

export interface PlanListProps {
  files: readonly PlanFile[];
  choices: readonly (Choice | null)[];
  selected: number;
  onSelect: (index: number) => void;
}

/** The files of a kit, with what will happen to each one. */
export function PlanList({ files, choices, selected, onSelect }: PlanListProps) {
  // A kit can have the same path twice, so the position is the key.
  const keys = useMemo(() => files.map((_, index) => String(index)), [files]);
  const selectKey = useCallback(
    (key: string) => {
      onSelect(Number(key));
    },
    [onSelect],
  );
  const { scroller, virtualizer, active, handlers } = useRowList(keys, {
    rowHeight: ROW_HEIGHT,
    selected: String(selected),
    onSelect: selectKey,
  });
  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
      <div
        role="grid"
        aria-label="Files to apply"
        aria-rowcount={files.length}
        className="relative"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map(({ index, start }) => {
          const file = files[index];
          if (!file) return null;
          const key = String(index);
          const { label, warn } = describe(file, choices[index] ?? null);
          return (
            <div
              key={key}
              role="row"
              data-index={index}
              aria-rowindex={index + 1}
              aria-selected={index === selected}
              tabIndex={index === active ? 0 : -1}
              style={{ transform: `translateY(${String(start)}px)` }}
              className={cn(
                "absolute inset-x-0 top-0 flex h-8 cursor-pointer items-center gap-2 px-3 text-small outline-none hover:bg-muted/60 focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset",
                index === selected && "bg-muted",
              )}
              onFocus={() => {
                handlers.onFocus(key);
              }}
              onKeyDown={(event) => {
                handlers.onKeyDown(event, index);
              }}
              onClick={() => {
                handlers.onSelect(key);
              }}
            >
              <span role="gridcell" className="min-w-0 flex-1 truncate font-mono" title={file.path}>
                {file.path}
              </span>
              <span
                role="gridcell"
                className={cn(
                  "shrink-0 text-caption",
                  warn ? "text-amber-800 dark:text-amber-400" : "text-muted-foreground",
                )}
              >
                {label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
