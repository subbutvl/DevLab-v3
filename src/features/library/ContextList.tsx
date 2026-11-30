import { defaultRangeExtractor, useVirtualizer, type Range } from "@tanstack/react-virtual";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ContextFile } from "@/core/context/find";
import { CONTEXT_ROW_HEIGHT, ContextRow, type ContextRowHandlers } from "./ContextRow";

export interface ContextListProps {
  files: readonly ContextFile[];
  /** The file whose preview is shown. */
  selected: string | null;
  onSelect: (key: string) => void;
}

/** The files, virtualized. The arrow keys move, and Enter shows the preview. */
export function ContextList({ files, selected, onSelect }: ContextListProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  /** Set when a key moved the active row: focus it once it is rendered. */
  const focusPending = useRef(false);
  // Filtering can hide the active row. Then the first one is next.
  const wanted = activeKey ?? selected;
  const active = Math.max(
    files.findIndex((file) => file.key === wanted),
    0,
  );

  const rangeExtractor = useCallback(
    (range: Range) =>
      // Always render the active row, so scrolling away doesn't lose keyboard focus.
      [...new Set([...defaultRangeExtractor(range), active])]
        .filter((index) => index < range.count)
        .sort((a, b) => a - b),
    [active],
  );
  // eslint-disable-next-line react-hooks/incompatible-library -- React Compiler isn't used
  const virtualizer = useVirtualizer({
    count: files.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => CONTEXT_ROW_HEIGHT,
    getItemKey: (index) => files[index]?.key ?? index,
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

  const handlers = useMemo<ContextRowHandlers>(() => {
    const focusRow = (index: number) => {
      const next = Math.min(Math.max(index, 0), files.length - 1);
      const file = files[next];
      if (!file) return;
      focusPending.current = true;
      setActiveKey(file.key);
      virtualizer.scrollToIndex(next);
    };
    return {
      onFocus: setActiveKey,
      onSelect,
      onKeyDown: (event, index) => {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        const file = files[index];
        if (event.key === "ArrowDown") focusRow(index + 1);
        else if (event.key === "ArrowUp") focusRow(index - 1);
        else if (event.key === "Home") focusRow(0);
        else if (event.key === "End") focusRow(files.length - 1);
        else if (event.key === "Enter" && file) onSelect(file.key);
        else return;
        event.preventDefault();
      },
    };
  }, [files, onSelect, virtualizer]);

  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
      <div
        role="grid"
        aria-label="AI context files"
        aria-rowcount={files.length}
        className="relative"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map(({ index, key, start }) => {
          const file = files[index];
          return file ? (
            <ContextRow
              key={key}
              file={file}
              index={index}
              top={start}
              active={index === active}
              selected={file.key === selected}
              handlers={handlers}
            />
          ) : null;
        })}
      </div>
    </div>
  );
}
