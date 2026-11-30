import { ArrowDown, ArrowUp, Star } from "lucide-react";
import {
  PROJECT_SORT_KEYS,
  type ProjectColumnId,
  type ProjectSort,
  type ProjectSortKey,
} from "@/core/projects/view";
import { COLUMN_LABELS } from "./projectColumns";

export interface HeaderCellProps {
  id: ProjectColumnId;
  sort: ProjectSort;
  onSortBy: (key: ProjectSortKey) => void;
}

export function HeaderCell({ id, sort, onSortBy }: HeaderCellProps) {
  const sortKey = PROJECT_SORT_KEYS.find((key) => key === id);
  if (id === "favorite") {
    return (
      <div role="columnheader" aria-label={COLUMN_LABELS[id]} className="flex justify-center">
        <Star className="size-3" aria-hidden />
      </div>
    );
  }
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
