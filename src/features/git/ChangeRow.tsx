import { Minus, Plus } from "lucide-react";
import { memo, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import type { ChangeGroup, ChangeItem } from "@/core/git/changes";
import { basename, relDirname } from "@/core/paths";
import { cn } from "@/lib/utils";
import { GROUP_LABELS, kindOf } from "./changeLabels";

export type ListRow =
  | { type: "group"; key: string; group: ChangeGroup; items: ChangeItem[] }
  | { type: "item"; key: string; item: ChangeItem };

/** They have to stay the same while the list scrolls. */
export interface ChangeRowHandlers {
  onFocus: (key: string) => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>, index: number) => void;
  onSelect: (item: ChangeItem) => void;
  /** Stages these items, or unstages them if they are staged. */
  onToggle: (items: readonly ChangeItem[]) => void;
}

export interface ChangeRowProps {
  row: ListRow;
  index: number;
  /** Distance from the top, in px. */
  top: number;
  /** The one row in the tab order. */
  active: boolean;
  /** Its diff is shown. */
  selected: boolean;
  /** A git action is running. */
  busy: boolean;
  /** Not every change is listed, so a group can't be changed as a whole. */
  incomplete: boolean;
  handlers: ChangeRowHandlers;
}

const rowClass =
  "group absolute inset-x-0 top-0 flex h-7 items-center gap-2 pr-1 pl-3 text-small outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset";

export const ChangeRow = memo(function ChangeRow(props: ChangeRowProps) {
  const { row, index, top, active, selected, busy, incomplete, handlers } = props;
  const tabIndex = active ? 0 : -1;
  const common = {
    role: "row",
    "data-index": index,
    "aria-rowindex": index + 1,
    tabIndex,
    style: { transform: `translateY(${String(top)}px)` },
    onFocus: () => {
      handlers.onFocus(row.key);
    },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      handlers.onKeyDown(event, index);
    },
  };

  const toggle = (items: readonly ChangeItem[], group: ChangeGroup, what: string) => {
    const verb = group === "staged" ? "Unstage" : "Stage";
    const Icon = group === "staged" ? Minus : Plus;
    return (
      <Button
        variant="ghost"
        size="icon-xs"
        tabIndex={tabIndex}
        disabled={busy}
        title={`${verb} ${what}`}
        aria-label={`${verb} ${what}`}
        onClick={() => {
          handlers.onToggle(items);
        }}
      >
        <Icon aria-hidden />
      </Button>
    );
  };

  if (row.type === "group") {
    const label = GROUP_LABELS[row.group];
    const canToggle = row.items.some((item) => item.blocked === null) && !incomplete;
    return (
      <div {...common} className={cn(rowClass, "border-b bg-muted/40")}>
        <span
          role="rowheader"
          className="text-caption font-medium tracking-[0.05em] text-muted-foreground uppercase"
        >
          {label} <span className="tabular-nums">{row.items.length}</span>
        </span>
        <span role="gridcell" className="ml-auto flex">
          {canToggle ? toggle(row.items, row.group, `all: ${label}`) : null}
        </span>
      </div>
    );
  }

  const { item } = row;
  const kind = kindOf(item);
  const folder = relDirname(item.path.replace(/\/$/, ""));
  const title = item.original ? `${item.original} → ${item.path}` : item.path;
  return (
    <div
      {...common}
      aria-selected={selected}
      className={cn(rowClass, "cursor-pointer hover:bg-muted/60", selected && "bg-muted")}
      onClick={(event) => {
        const { target } = event;
        if (target instanceof Element && target.closest("button") === null) handlers.onSelect(item);
      }}
    >
      <span
        role="gridcell"
        aria-label={kind.name}
        title={kind.name}
        className={cn("w-3 shrink-0 text-center font-mono", kind.className)}
      >
        {kind.letter}
      </span>
      <span role="gridcell" className="flex min-w-0 flex-1 items-baseline gap-2" title={title}>
        <span
          className={cn(
            "max-w-full shrink-0 truncate font-mono",
            item.kind === "deleted" && "line-through",
          )}
        >
          {basename(item.path)}
        </span>
        <span className="truncate font-mono text-caption text-muted-foreground">{folder}</span>
      </span>
      <span role="gridcell" className="flex shrink-0">
        {item.blocked === null ? toggle([item], item.group, item.path) : null}
      </span>
    </div>
  );
});
