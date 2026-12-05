import { useId } from "react";
import { STATUS_LABELS } from "@/components/common/statusLabels";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PROJECT_STATUSES } from "@/core/activity/status";
import { MIN_SIZES, type CleanupFilters as Filters } from "@/core/health/cleanup";

export interface CleanupFiltersProps {
  filters: Filters;
  /** Every build folder name, for the name filter. */
  names: readonly string[];
  onChange: (filters: Filters) => void;
}

function toggle<T>(list: readonly T[], item: T, on: boolean): T[] {
  return on ? [...list.filter((x) => x !== item), item] : list.filter((x) => x !== item);
}

/** Which build folders the cleanup lists: by activity, name and size. */
export function CleanupFilters({ filters, names, onChange }: CleanupFiltersProps) {
  const id = useId();
  const sizeLabel = `${id}-size`;
  return (
    <div className="flex flex-col gap-2 border-b px-4 py-3 text-small">
      <Input
        type="search"
        aria-label="Search build folders"
        placeholder="Search projects and folders…"
        className="h-8"
        value={filters.query}
        onChange={(event) => {
          onChange({ ...filters, query: event.target.value });
        }}
      />
      <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <legend className="float-left mr-2 text-muted-foreground">Activity</legend>
        {PROJECT_STATUSES.map((status) => (
          <label key={status} className="flex items-center gap-1.5">
            <Checkbox
              checked={filters.statuses.includes(status)}
              onCheckedChange={(checked) => {
                onChange({
                  ...filters,
                  statuses: toggle(filters.statuses, status, checked === true),
                });
              }}
            />
            {STATUS_LABELS[status]}
          </label>
        ))}
      </fieldset>
      {names.length > 0 ? (
        <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <legend className="float-left mr-2 text-muted-foreground">Folders</legend>
          {names.map((name) => (
            <label key={name} className="flex items-center gap-1.5 font-mono">
              <Checkbox
                checked={!filters.hiddenNames.includes(name)}
                onCheckedChange={(checked) => {
                  onChange({
                    ...filters,
                    hiddenNames: toggle(filters.hiddenNames, name, checked !== true),
                  });
                }}
              />
              {name}
            </label>
          ))}
        </fieldset>
      ) : null}
      <div className="flex items-center gap-2">
        <span id={sizeLabel} className="text-muted-foreground">
          Size
        </span>
        <Select
          value={String(filters.minBytes)}
          onValueChange={(value) => {
            onChange({ ...filters, minBytes: Number(value) });
          }}
        >
          <SelectTrigger size="sm" aria-labelledby={sizeLabel} className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {MIN_SIZES.map((option) => (
              <SelectItem key={option.bytes} value={String(option.bytes)}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
