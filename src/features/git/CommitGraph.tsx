import { memo } from "react";
import type { GraphLine, GraphRow } from "@/core/git/graph";
import { cn } from "@/lib/utils";

const COLUMN = 12;
const MIDDLE = 14;
/** More branches than this share the last column. */
export const MAX_COLUMNS = 12;
export const GRAPH_ROW_HEIGHT = 2 * MIDDLE;

/** The workspace colors. They only tell the lines apart. Full names, for Tailwind. */
const COLORS = [
  "text-blue-500",
  "text-pink-500",
  "text-teal-500",
  "text-amber-500",
  "text-violet-500",
  "text-green-500",
  "text-red-500",
  "text-slate-500",
];

const colorOf = (column: number) => COLORS[column % COLORS.length];
const x = (column: number) => (Math.min(column, MAX_COLUMNS - 1) + 0.5) * COLUMN;

export interface CommitGraphProps {
  row: GraphRow;
  /** Columns to leave room for. */
  width: number;
}

/** One row's part of the graph. Decorative: the details name a commit's parents. */
export const CommitGraph = memo(function CommitGraph({ row, width }: CommitGraphProps) {
  // Lines take the color of the branch that they belong to: the far end from the dot.
  const draw = (lines: GraphLine[], top: number, colorFrom: "from" | "to") =>
    lines.map((line) => (
      <path
        key={`${String(top)}-${String(line.from)}-${String(line.to)}`}
        className={colorOf(line[colorFrom])}
        d={curve(x(line.from), x(line.to), top)}
      />
    ));
  return (
    <svg
      aria-hidden
      width={Math.min(width, MAX_COLUMNS) * COLUMN}
      height={GRAPH_ROW_HEIGHT}
      className="shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
    >
      {draw(row.top, 0, "from")}
      {draw(row.bottom, MIDDLE, "to")}
      <circle
        cx={x(row.column)}
        cy={MIDDLE}
        r={3.5}
        className={cn("fill-current stroke-background", colorOf(row.column))}
      />
    </svg>
  );
});

function curve(from: number, to: number, top: number): string {
  const [start, end, half] = [top, top + MIDDLE, top + MIDDLE / 2].map(String);
  const [a, b] = [String(from), String(to)];
  if (from === to) return `M${a} ${start ?? ""}V${end ?? ""}`;
  return `M${a} ${start ?? ""}C${a} ${half ?? ""} ${b} ${half ?? ""} ${b} ${end ?? ""}`;
}
