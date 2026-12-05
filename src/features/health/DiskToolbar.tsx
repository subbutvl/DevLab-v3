import { useId } from "react";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { SizeShow, SizeView } from "@/core/health/sizes";

const SHOW_OPTIONS: readonly { value: SizeShow; label: string }[] = [
  { value: "all", label: "All projects" },
  { value: "measured", label: "Measured" },
  { value: "unmeasured", label: "Not measured" },
  { value: "old", label: "Old sizes" },
  { value: "incomplete", label: "Incomplete" },
];

export interface DiskToolbarProps {
  view: SizeView;
  onChange: (view: SizeView) => void;
  shown: number;
  total: number;
}

/** Search and filter for the Disk view. Sorting is in the column headers. */
export function DiskToolbar({ view, onChange, shown, total }: DiskToolbarProps) {
  const showLabel = useId();
  return (
    <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2 text-small">
      <Input
        type="search"
        aria-label="Search projects"
        placeholder="Search projects…"
        className="h-8 min-w-40 flex-1"
        value={view.query}
        onChange={(event) => {
          onChange({ ...view, query: event.target.value });
        }}
      />
      <span id={showLabel} className="sr-only">
        Show
      </span>
      <Select
        value={view.show}
        onValueChange={(value) => {
          const show = SHOW_OPTIONS.find((option) => option.value === value)?.value;
          if (show) onChange({ ...view, show });
        }}
      >
        <SelectTrigger size="sm" aria-labelledby={showLabel} className="w-40">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {SHOW_OPTIONS.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <span className="text-muted-foreground tabular-nums" aria-live="polite">
        {shown === total
          ? `${String(total)} projects`
          : `${String(shown)} of ${String(total)} projects`}
      </span>
    </div>
  );
}
