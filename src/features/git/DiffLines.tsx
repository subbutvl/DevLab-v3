import { useVirtualizer } from "@tanstack/react-virtual";
import { memo, useMemo, useRef } from "react";
import type { DiffLine, DiffLineType, ParsedDiff } from "@/core/git/diff";
import { cn } from "@/lib/utils";

const LINE_HEIGHT = 18;
/** Two columns of line numbers, the sign and the padding, in characters. */
const FRAME_CHARS = 18;
const TAB_SIZE = 4;

const LINE_CLASS: Record<DiffLineType, string> = {
  hunk: "bg-muted/60 text-muted-foreground",
  context: "",
  added: "bg-emerald-500/15",
  deleted: "bg-rose-500/15",
  note: "text-muted-foreground italic",
};

/** Not just a color: the sign says the same. */
const SIGN: Record<DiffLineType, string> = {
  hunk: "",
  context: "",
  added: "+",
  deleted: "-",
  note: "",
};

export interface DiffLinesProps {
  diff: ParsedDiff;
  /** For screen readers. */
  label: string;
}

/** A read-only, unified diff. Virtualized, so 5,000 lines are no problem. */
export function DiffLines({ diff, label }: DiffLinesProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const { lines } = diff;
  // The widest line decides the width, so scrolling sideways doesn't change it.
  const width = useMemo(
    () =>
      lines.reduce(
        (widest, { text }) => Math.max(widest, text.replaceAll("\t", " ".repeat(TAB_SIZE)).length),
        0,
      ) + FRAME_CHARS,
    [lines],
  );
  // eslint-disable-next-line react-hooks/incompatible-library -- React Compiler isn't used
  const virtualizer = useVirtualizer({
    count: lines.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => LINE_HEIGHT,
    overscan: 20,
  });

  return (
    <div
      ref={scroller}
      role="region"
      aria-label={label}
      // Focusable, so it also scrolls with the keyboard.
      tabIndex={0}
      className="h-full overflow-auto font-mono text-small leading-[18px] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      <div
        className="relative min-w-full"
        style={{
          height: virtualizer.getTotalSize(),
          width: `${String(width)}ch`,
          tabSize: TAB_SIZE,
        }}
      >
        {virtualizer.getVirtualItems().map((item) => {
          const line = lines[item.index];
          return line ? <DiffRow key={item.index} line={line} top={item.start} /> : null;
        })}
      </div>
    </div>
  );
}

const DiffRow = memo(function DiffRow({ line, top }: { line: DiffLine; top: number }) {
  return (
    <div
      className={cn("absolute inset-x-0 top-0 flex h-[18px] whitespace-pre", LINE_CLASS[line.type])}
      style={{ transform: `translateY(${String(top)}px)` }}
    >
      {[line.before, line.after].map((number, index) => (
        <span
          key={index}
          className="w-[6ch] shrink-0 pr-[1ch] text-right text-muted-foreground tabular-nums select-none"
        >
          {number}
        </span>
      ))}
      <span className="w-[2ch] shrink-0 text-center">{SIGN[line.type]}</span>
      <span>{line.text}</span>
    </div>
  );
});
