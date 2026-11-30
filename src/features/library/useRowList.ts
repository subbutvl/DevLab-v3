import { defaultRangeExtractor, useVirtualizer, type Range } from "@tanstack/react-virtual";
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";

/** They stay the same while the list scrolls. */
export interface RowHandlers {
  onFocus: (key: string) => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>, index: number) => void;
  onSelect: (key: string) => void;
}

export interface RowListOptions {
  rowHeight: number;
  /** The selected row is in the tab order until another one gets the focus. */
  selected: string | null;
  onSelect: (key: string) => void;
}

/**
 * A virtualized list with one row in the tab order. The arrow keys, Home and End move, and
 * Enter selects. Rows need `data-index`. Rows whose key is null are headings, which are
 * skipped. `keys` has to stay the same object while its content does.
 */
export function useRowList(keys: readonly (string | null)[], options: RowListOptions) {
  const { rowHeight, selected, onSelect } = options;
  const scroller = useRef<HTMLDivElement>(null);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  /** Set when a key moved the active row: focus it once it is rendered. */
  const focusPending = useRef(false);
  const first = keys.findIndex((key) => key !== null);
  // Filtering can hide the active row. Then the first one is next.
  const wanted = activeKey ?? selected;
  const found = wanted === null ? -1 : keys.indexOf(wanted);
  const active = found === -1 ? first : found;

  const rangeExtractor = useCallback(
    (range: Range) =>
      // Always render the active row, so scrolling away doesn't lose keyboard focus.
      [...new Set([...defaultRangeExtractor(range), active])]
        .filter((index) => index >= 0 && index < range.count)
        .sort((a, b) => a - b),
    [active],
  );
  // eslint-disable-next-line react-hooks/incompatible-library -- React Compiler isn't used
  const virtualizer = useVirtualizer({
    count: keys.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => rowHeight,
    getItemKey: (index) => keys[index] ?? index,
    overscan: 10,
    rangeExtractor,
  });

  useLayoutEffect(() => {
    if (!focusPending.current) return;
    const row = scroller.current?.querySelector<HTMLElement>(`[data-index="${String(active)}"]`);
    if (!row) return; // not rendered yet
    focusPending.current = false;
    row.focus({ preventScroll: true });
  });

  const handlers = useMemo<RowHandlers>(() => {
    /** Goes on to the next row that isn't a heading. */
    const focusFrom = (start: number, step: 1 | -1) => {
      for (let index = start; index >= 0 && index < keys.length; index += step) {
        const key = keys[index];
        if (typeof key !== "string") continue;
        focusPending.current = true;
        setActiveKey(key);
        virtualizer.scrollToIndex(index);
        return;
      }
    };
    return {
      onFocus: setActiveKey,
      onSelect,
      onKeyDown: (event, index) => {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        const key = keys[index];
        if (event.key === "ArrowDown") focusFrom(index + 1, 1);
        else if (event.key === "ArrowUp") focusFrom(index - 1, -1);
        else if (event.key === "Home") focusFrom(0, 1);
        else if (event.key === "End") focusFrom(keys.length - 1, -1);
        else if (event.key === "Enter" && typeof key === "string") onSelect(key);
        else return;
        event.preventDefault();
      },
    };
  }, [keys, onSelect, virtualizer]);

  return { scroller, virtualizer, active, handlers };
}
