import { ArrowDown, ArrowUp } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SortHeaderProps<T extends string> {
  label: string;
  value: T;
  /** The column the table is sorted by. */
  sort: T;
  descending: boolean;
  onSort: (value: T) => void;
  className?: string;
  align?: "left" | "right";
}

/** A column header that sorts the table; again flips the direction. */
export function SortHeader<T extends string>(props: SortHeaderProps<T>) {
  const active = props.sort === props.value;
  const Arrow = props.descending ? ArrowDown : ArrowUp;
  return (
    <th
      scope="col"
      aria-sort={active ? (props.descending ? "descending" : "ascending") : undefined}
      className={cn("py-1.5 font-medium", props.align === "right" && "text-right", props.className)}
    >
      <button
        type="button"
        className={cn(
          "inline-flex items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
          active && "text-foreground",
        )}
        onClick={() => {
          props.onSort(props.value);
        }}
      >
        {props.label}
        {active ? <Arrow aria-hidden className="size-3" /> : null}
      </button>
    </th>
  );
}
