import { TriangleAlert } from "lucide-react";
import { memo, useMemo } from "react";
import type { LibraryItem } from "@/core/library/item";
import { cn } from "@/lib/utils";
import { ITEM_TYPE_INFO } from "./itemTypes";
import { useRowList, type RowHandlers } from "./useRowList";

const ROW_HEIGHT = 40;

export interface ItemListProps {
  items: readonly LibraryItem[];
  selected: string | null;
  onSelect: (id: string) => void;
}

/** The items of the library, virtualized. Enter shows one. */
export function ItemList({ items, selected, onSelect }: ItemListProps) {
  const keys = useMemo(() => items.map((item) => item.id), [items]);
  const { scroller, virtualizer, active, handlers } = useRowList(keys, {
    rowHeight: ROW_HEIGHT,
    selected,
    onSelect,
  });

  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
      <div
        role="grid"
        aria-label="Library items"
        aria-rowcount={items.length}
        className="relative"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map(({ index, key, start }) => {
          const item = items[index];
          return item ? (
            <ItemRow
              key={key}
              item={item}
              index={index}
              top={start}
              active={index === active}
              selected={item.id === selected}
              handlers={handlers}
            />
          ) : null;
        })}
      </div>
    </div>
  );
}

interface ItemRowProps {
  item: LibraryItem;
  index: number;
  /** Distance from the top, in px. */
  top: number;
  /** The one row in the tab order. */
  active: boolean;
  selected: boolean;
  handlers: RowHandlers;
}

const ItemRow = memo(function ItemRow(props: ItemRowProps) {
  const { item, index, top, active, selected, handlers } = props;
  const { label, Icon } = ITEM_TYPE_INFO[item.type];
  return (
    <div
      role="row"
      data-index={index}
      aria-rowindex={index + 1}
      aria-selected={selected}
      tabIndex={active ? 0 : -1}
      style={{ transform: `translateY(${String(top)}px)` }}
      className={cn(
        "absolute inset-x-0 top-0 flex h-10 cursor-pointer items-center gap-2 px-3 text-small outline-none hover:bg-muted/60 focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset",
        selected && "bg-muted",
      )}
      onFocus={() => {
        handlers.onFocus(item.id);
      }}
      onKeyDown={(event) => {
        handlers.onKeyDown(event, index);
      }}
      onClick={() => {
        handlers.onSelect(item.id);
      }}
    >
      <span role="gridcell" title={label} className="shrink-0">
        <Icon role="img" aria-label={label} className="size-4 text-muted-foreground" />
      </span>
      <span role="gridcell" className="flex min-w-0 flex-1 flex-col">
        <span className="truncate" title={item.name}>
          {item.name}
        </span>
        <span className="truncate text-caption text-muted-foreground">
          {item.details ? item.details.description || item.details.tags.join(", ") : item.id}
        </span>
      </span>
      {item.details === null ? (
        <span
          role="gridcell"
          className="flex shrink-0 items-center gap-1 text-caption text-amber-800 dark:text-amber-400"
        >
          <TriangleAlert className="size-3.5" aria-hidden />
          Not valid
        </span>
      ) : null}
    </div>
  );
});
