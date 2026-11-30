import { defaultRangeExtractor, useVirtualizer, type Range } from "@tanstack/react-virtual";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import type { EntryRow, TreeRow } from "@/core/files/tree";
import { FileTreeRow } from "./FileTreeRow";
import { useTreeKeys } from "./useTreeKeys";

const ROW_HEIGHT = 26;

export interface FileTreeProps {
  rows: readonly TreeRow[];
  /** The file whose preview is shown. */
  selected: string | null;
  onToggle: (folder: EntryRow) => void;
  onOpen: (path: string) => void;
  /** Reads the folders that failed again. */
  onRetry: () => void;
  onRename: (row: EntryRow) => void;
  onTrash: (row: EntryRow) => void;
  /** The focused or right-clicked entry. Null is the empty space. */
  onTarget: (row: EntryRow | null) => void;
}

/** Stays the same when rows are added or removed above. */
const keyOf = (row: TreeRow) =>
  row.type === "entry" ? `entry:${row.path}` : `${row.note}:${row.path}`;

/** A virtualized tree: only the rows that can be seen are drawn. */
export function FileTree(props: FileTreeProps) {
  const { rows, selected, onToggle, onOpen, onRetry, onRename, onTrash, onTarget } = props;
  const scroller = useRef<HTMLDivElement>(null);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  /** Set when a key moved the active row: focus it once it is rendered. */
  const focusPending = useRef(false);

  const wantedKey = activeKey ?? (selected === null ? null : `entry:${selected}`);
  const activeIndex = Math.max(
    0,
    rows.findIndex((row) => keyOf(row) === wantedKey),
  );
  const selectedIndex = rows.findIndex((row) => row.type === "entry" && row.path === selected);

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
    getItemKey: (index) => {
      const row = rows[index];
      return row ? keyOf(row) : index;
    },
    overscan: 10,
    rangeExtractor,
  });

  // Shows the open file once its folders are loaded, for example after following a link.
  const revealed = useRef<string | null>(null);
  useEffect(() => {
    if (selectedIndex === -1 || revealed.current === selected) return;
    revealed.current = selected;
    virtualizer.scrollToIndex(selectedIndex);
  }, [selected, selectedIndex, virtualizer]);

  useLayoutEffect(() => {
    if (!focusPending.current) return;
    const row = scroller.current?.querySelector<HTMLElement>(
      `[data-index="${String(activeIndex)}"]`,
    );
    if (!row) return; // not rendered yet
    focusPending.current = false;
    row.focus({ preventScroll: true });
  });

  const moveTo = (index: number) => {
    const next = Math.min(Math.max(index, 0), rows.length - 1);
    const row = rows[next];
    if (!row || next === activeIndex) return;
    focusPending.current = true;
    setActiveKey(keyOf(row));
    virtualizer.scrollToIndex(next);
  };

  const onFocus = useCallback(
    (index: number) => {
      const row = rows[index];
      if (!row) return;
      setActiveKey(keyOf(row));
      if (row.type === "entry") onTarget(row);
    },
    [rows, onTarget],
  );
  const onSelect = useCallback(
    (row: TreeRow) => {
      if (row.type === "note") {
        if (row.note === "error") onRetry();
      } else if (row.kind === "folder") onToggle(row);
      else onOpen(row.path);
    },
    [onRetry, onToggle, onOpen],
  );
  const onKeyDown = useTreeKeys({
    rows,
    activeIndex,
    moveTo,
    onToggle,
    onSelect,
    onRename,
    onTrash,
  });

  const onContextMenu = (event: MouseEvent<HTMLDivElement>) => {
    const element =
      event.target instanceof Element ? event.target.closest<HTMLElement>("[data-index]") : null;
    const row = element ? rows[Number(element.dataset["index"])] : undefined;
    onTarget(row?.type === "entry" ? row : null);
  };

  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-auto" onContextMenu={onContextMenu}>
      <div
        role="tree"
        aria-label="Files"
        className="relative"
        style={{ height: virtualizer.getTotalSize() }}
        onKeyDown={onKeyDown}
      >
        {virtualizer.getVirtualItems().map((item) => {
          const row = rows[item.index];
          return row ? (
            <FileTreeRow
              key={item.key}
              row={row}
              index={item.index}
              top={item.start}
              active={item.index === activeIndex}
              selected={item.index === selectedIndex}
              onFocus={onFocus}
              onSelect={onSelect}
            />
          ) : null;
        })}
      </div>
    </div>
  );
}
