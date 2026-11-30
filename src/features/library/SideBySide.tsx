import { useVirtualizer } from "@tanstack/react-virtual";
import { memo, useMemo, useRef } from "react";
import { compareLines, type SideBySideRow } from "@/core/context/lineDiff";
import { normalizeText } from "@/core/context/similar";
import { cn } from "@/lib/utils";
import { pluralize } from "@/lib/utils/format";

const LINE_HEIGHT = 18;

export interface SideBySideProps {
  /** The texts of both files. */
  left: string;
  right: string;
  /** For screen readers. */
  label: string;
}

/** Two texts side by side, read-only. Long lines wrap, and only what can be seen is drawn. */
export function SideBySide({ left, right, label }: SideBySideProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const { rows, rough } = useMemo(
    () => compareLines(normalizeText(left).split("\n"), normalizeText(right).split("\n")),
    [left, right],
  );
  const different = useMemo(() => rows.filter((row) => !row.same).length, [rows]);
  // eslint-disable-next-line react-hooks/incompatible-library -- React Compiler isn't used
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => LINE_HEIGHT,
    overscan: 20,
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <p role="status" className="border-b bg-muted/40 px-3 py-1.5 text-small">
        {different === 0
          ? "These files have the same content. Line endings and spaces at the end of lines don't count."
          : `${pluralize(different, "line")} different.`}
        {rough
          ? " They differ too much to line up: the different part shows each file from its start."
          : null}
      </p>
      <div
        ref={scroller}
        role="region"
        aria-label={label}
        // Focusable, so it also scrolls with the keyboard.
        tabIndex={0}
        className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto font-mono text-small leading-[18px] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <div className="relative" style={{ height: virtualizer.getTotalSize() }}>
          {virtualizer.getVirtualItems().map(({ index, start }) => {
            const row = rows[index];
            return row ? (
              <div
                key={index}
                ref={virtualizer.measureElement}
                data-index={index}
                className="absolute inset-x-0 top-0"
                style={{ transform: `translateY(${String(start)}px)` }}
              >
                <Row row={row} />
              </div>
            ) : null;
          })}
        </div>
      </div>
    </div>
  );
}

const Row = memo(function Row({ row }: { row: SideBySideRow }) {
  return (
    <div className="grid min-h-[18px] grid-cols-2">
      <Side side={row.left} changed={!row.same} sign="-" className="border-r bg-rose-500/15" />
      <Side side={row.right} changed={!row.same} sign="+" className="bg-emerald-500/15" />
    </div>
  );
});

interface SideProps {
  side: SideBySideRow["left"];
  changed: boolean;
  /** Not just a color: the sign says the same. */
  sign: "-" | "+";
  /** With the background of changed lines. */
  className: string;
}

function Side({ side, changed, sign, className }: SideProps) {
  return (
    <div
      className={cn(
        "flex min-w-0",
        className,
        !changed && "bg-transparent",
        side === null && "bg-muted/40",
      )}
    >
      <span className="w-[6ch] shrink-0 pr-[1ch] text-right text-muted-foreground tabular-nums select-none">
        {side?.line}
      </span>
      <span className="w-[2ch] shrink-0 text-center">{changed && side ? sign : ""}</span>
      <span className="min-w-0 flex-1 pr-2 wrap-anywhere whitespace-pre-wrap">{side?.text}</span>
    </div>
  );
}
