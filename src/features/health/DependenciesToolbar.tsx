import { PackageSearch, Square } from "lucide-react";
import { useId } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { DependencyShow, DependencyView } from "@/core/health/dependencies";
import type { CheckProgress } from "./dependencyQueries";

const SHOW_OPTIONS: readonly { value: DependencyShow; label: string }[] = [
  { value: "all", label: "All projects" },
  { value: "findings", label: "With findings" },
  { value: "unchecked", label: "Not checked" },
  { value: "runtime", label: "Runtime ended or ending" },
];

export interface DependenciesToolbarProps {
  view: DependencyView;
  onChange: (view: DependencyView) => void;
  shown: number;
  total: number;
  selected: number;
  progress: CheckProgress | null;
  running: boolean;
  onCheck: () => void;
  onCancel: () => void;
}

/** Search, filter, and starting or stopping checks. Sorting is in the column headers. */
export function DependenciesToolbar(props: DependenciesToolbarProps) {
  const { view, onChange, shown, total, selected, progress, running } = props;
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
        <SelectTrigger size="sm" aria-labelledby={showLabel} className="w-52">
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
      {running ? (
        <>
          <span role="status" className="text-muted-foreground">
            Checking…{" "}
            {progress
              ? `${String(progress.index + 1)} of ${String(progress.count)}: ${progress.name}`
              : ""}
          </span>
          <Button variant="outline" size="sm" onClick={props.onCancel}>
            <Square aria-hidden />
            Cancel
          </Button>
        </>
      ) : (
        <Button
          variant="outline"
          size="sm"
          aria-disabled={selected === 0}
          title={selected === 0 ? "Select projects to check first" : undefined}
          onClick={() => {
            if (selected > 0) props.onCheck();
          }}
        >
          <PackageSearch aria-hidden />
          {selected === 0 ? "Check…" : `Check ${String(selected)}…`}
        </Button>
      )}
    </div>
  );
}
