import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export interface FilterMenuOption {
  value: string;
  label: string;
  count: number;
}

export interface FilterMenuProps {
  label: string;
  options: FilterMenuOption[];
  selected: readonly string[];
  onChange: (selected: string[]) => void;
}

/** A filter where any number of values can be checked. */
export function FilterMenu({ label, options, selected, onChange }: FilterMenuProps) {
  // Keep checked values that no project has any more, so they can still be unchecked.
  const all = [
    ...options,
    ...selected
      .filter((value) => !options.some((option) => option.value === value))
      .map((value) => ({ value, label: value.charAt(0).toUpperCase() + value.slice(1), count: 0 })),
  ];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" disabled={all.length === 0}>
          {label}
          {selected.length > 0 ? (
            <span className="rounded bg-muted px-1 text-micro tabular-nums">{selected.length}</span>
          ) : null}
          <ChevronDown aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 min-w-48">
        {all.map(({ value, label: optionLabel, count }) => (
          <DropdownMenuCheckboxItem
            key={value}
            checked={selected.includes(value)}
            onSelect={(event) => {
              event.preventDefault(); // stay open to check several
            }}
            onCheckedChange={(checked) => {
              onChange(checked ? [...selected, value] : selected.filter((item) => item !== value));
            }}
          >
            <span className="flex-1">{optionLabel}</span>
            <span className="text-caption text-muted-foreground tabular-nums">{count}</span>
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
