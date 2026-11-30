import { defaultRangeExtractor, useVirtualizer, type Range } from "@tanstack/react-virtual";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { itemAfterMove, type ChangeItem, type groupChanges } from "@/core/git/changes";
import { ChangeRow, type ChangeRowHandlers, type ListRow } from "./ChangeRow";

const ROW_HEIGHT = 28;

export interface ChangesListProps {
  groups: ReturnType<typeof groupChanges>;
  /** The item whose diff is shown. */
  selectedKey: string | null;
  busy: boolean;
  incomplete: boolean;
  onSelect: (item: ChangeItem) => void;
  onToggle: (items: readonly ChangeItem[]) => void;
}

/**
 * The changed files by group, virtualized. Arrow keys move, Enter shows the diff, and Space
 * stages or unstages.
 */
export function ChangesList(props: ChangesListProps) {
  const { groups, selectedKey, busy, incomplete, onSelect, onToggle } = props;
  const scroller = useRef<HTMLDivElement>(null);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  /** Set when a key moved the active row: focus it once it is rendered. */
  const focusPending = useRef(false);

  const rows = useMemo<ListRow[]>(
    () =>
      groups.flatMap(({ group, items }): ListRow[] => [
        { type: "group", key: `group:${group}`, group, items },
        ...items.map((item): ListRow => ({ type: "item", key: item.key, item })),
      ]),
    [groups],
  );
  const items = useMemo(() => groups.flatMap((group) => group.items), [groups]);
  const previousItems = useRef(items);
  const found = rows.findIndex((row) => row.key === (activeKey ?? selectedKey));

  const rangeExtractor = useCallback(
    (range: Range) =>
      // Always render the active row, so scrolling away doesn't lose keyboard focus.
      [...new Set([...defaultRangeExtractor(range), Math.max(found, 0)])]
        .filter((index) => index < range.count)
        .sort((a, b) => a - b),
    [found],
  );
  // eslint-disable-next-line react-hooks/incompatible-library -- React Compiler isn't used
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    getItemKey: (index) => rows[index]?.key ?? index,
    overscan: 10,
    rangeExtractor,
  });

  const focusRow = useCallback(
    (index: number) => {
      const next = Math.min(Math.max(index, 0), rows.length - 1);
      const row = rows[next];
      if (!row) return;
      focusPending.current = true;
      setActiveKey(row.key);
      virtualizer.scrollToIndex(next);
    },
    [rows, virtualizer],
  );

  useLayoutEffect(() => {
    const before = previousItems.current;
    previousItems.current = items;
    // The focused row is gone, for example because its file was staged.
    if (found !== -1 || activeKey === null || document.activeElement !== document.body) return;
    const next = itemAfterMove(before, items, activeKey);
    focusRow(next ? rows.findIndex((row) => row.key === next.key) : 0);
  }, [found, activeKey, focusRow, items, rows]);

  useLayoutEffect(() => {
    // Until the new active row is known, this would focus the first one.
    if (!focusPending.current || found === -1) return;
    const row = scroller.current?.querySelector<HTMLElement>(`[data-index="${String(found)}"]`);
    if (!row) return; // not rendered yet
    focusPending.current = false;
    row.focus({ preventScroll: true });
  });

  const handlers = useMemo<ChangeRowHandlers>(
    () => ({
      onFocus: setActiveKey,
      onSelect,
      onToggle,
      onKeyDown: (event, index) => {
        if (event.target !== event.currentTarget) return; // a button in the row
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        const row = rows[index];
        if (event.key === "ArrowDown") focusRow(index + 1);
        else if (event.key === "ArrowUp") focusRow(index - 1);
        else if (event.key === "Home") focusRow(0);
        else if (event.key === "End") focusRow(rows.length - 1);
        else if (event.key === "Enter" && row?.type === "item") onSelect(row.item);
        else if (event.key === " " && row) {
          if (row.type === "item") onToggle([row.item]);
          else if (!incomplete) onToggle(row.items);
        } else return;
        event.preventDefault();
      },
    }),
    [rows, focusRow, onSelect, onToggle, incomplete],
  );

  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-auto">
      <div
        role="grid"
        aria-label="Changed files"
        aria-rowcount={rows.length}
        className="relative"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map((virtual) => {
          const row = rows[virtual.index];
          return row ? (
            <ChangeRow
              key={virtual.key}
              row={row}
              index={virtual.index}
              top={virtual.start}
              active={virtual.index === Math.max(found, 0)}
              selected={row.key === selectedKey}
              busy={busy}
              incomplete={incomplete}
              handlers={handlers}
            />
          ) : null;
        })}
      </div>
    </div>
  );
}
