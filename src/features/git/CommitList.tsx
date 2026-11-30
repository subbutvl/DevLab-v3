import { defaultRangeExtractor, useVirtualizer, type Range } from "@tanstack/react-virtual";
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { GraphRow } from "@/core/git/graph";
import type { Label, LogEntry } from "@/core/git/history";
import { GRAPH_ROW_HEIGHT } from "./CommitGraph";
import { CommitRow, type CommitRowHandlers } from "./CommitRow";

export interface CommitListProps {
  commits: readonly LogEntry[];
  graph: readonly GraphRow[];
  labels: ReadonlyMap<string, Label[]>;
  /** The commit whose details are shown. */
  selected: string | null;
  onSelect: (hash: string) => void;
  /** Below the last commit. */
  footer: ReactNode;
}

/** The commits, virtualized. The arrow keys move, and Enter shows the details. */
export function CommitList(props: CommitListProps) {
  const { commits, graph, labels, selected, onSelect, footer } = props;
  const scroller = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState(0);
  /** Set when a key moved the active row: focus it once it is rendered. */
  const focusPending = useRef(false);
  const active = Math.min(position, commits.length - 1);
  // The same for every row, so the texts line up.
  const graphWidth = useMemo(
    () => graph.reduce((widest, { width }) => Math.max(widest, width), 1),
    [graph],
  );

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
    count: commits.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => GRAPH_ROW_HEIGHT,
    getItemKey: (index) => commits[index]?.hash ?? index,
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

  const handlers = useMemo<CommitRowHandlers>(() => {
    const focusRow = (index: number) => {
      const next = Math.min(Math.max(index, 0), commits.length - 1);
      focusPending.current = true;
      setPosition(next);
      virtualizer.scrollToIndex(next);
    };
    return {
      onFocus: setPosition,
      onSelect,
      onKeyDown: (event, index) => {
        if (event.target !== event.currentTarget) return; // the button in the row
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        const commit = commits[index];
        if (event.key === "ArrowDown") focusRow(index + 1);
        else if (event.key === "ArrowUp") focusRow(index - 1);
        else if (event.key === "Home") focusRow(0);
        else if (event.key === "End") focusRow(commits.length - 1);
        else if (event.key === "Enter" && commit) onSelect(commit.hash);
        else return;
        event.preventDefault();
      },
    };
  }, [commits, onSelect, virtualizer]);

  return (
    <div ref={scroller} className="@container min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
      <div
        role="grid"
        aria-label="Commits"
        aria-rowcount={commits.length}
        className="relative"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map(({ index, key, start }) => {
          const commit = commits[index];
          const row = graph[index];
          return commit && row ? (
            <CommitRow
              key={key}
              commit={commit}
              graph={row}
              graphWidth={graphWidth}
              labels={labels.get(commit.hash)}
              index={index}
              top={start}
              active={index === active}
              selected={commit.hash === selected}
              handlers={handlers}
            />
          ) : null;
        })}
      </div>
      {footer}
    </div>
  );
}
