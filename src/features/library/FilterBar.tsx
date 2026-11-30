import { useId } from "react";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ITEM_TYPES, type ItemType } from "@/core/context/patterns";
import { ITEM_TYPE_INFO } from "./itemTypes";

const ALL_TYPES = "all";

export interface FilterBarProps {
  /** The accessible name of the search field. */
  label: string;
  placeholder: string;
  query: string;
  onQueryChange: (query: string) => void;
  /** Null shows every type. */
  type: ItemType | null;
  onTypeChange: (type: ItemType | null) => void;
  /** The types that can be chosen, with how many there are. */
  counts: ReadonlyMap<ItemType, number>;
  total: number;
}

/** A search field and a type filter. */
export function FilterBar(props: FilterBarProps) {
  const { label, placeholder, query, onQueryChange, type, onTypeChange, counts, total } = props;
  const typeLabel = useId();
  return (
    <div className="flex gap-2 border-b p-2">
      <Input
        type="search"
        aria-label={label}
        placeholder={placeholder}
        className="min-w-0 flex-1"
        value={query}
        onChange={(event) => {
          onQueryChange(event.target.value);
        }}
      />
      <span id={typeLabel} className="sr-only">
        Type
      </span>
      <Select
        value={type ?? ALL_TYPES}
        onValueChange={(value) => {
          onTypeChange(ITEM_TYPES.find((item) => item === value) ?? null);
        }}
      >
        <SelectTrigger size="sm" aria-labelledby={typeLabel} className="w-44">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_TYPES}>All types ({total})</SelectItem>
          {ITEM_TYPES.filter((item) => counts.has(item)).map((item) => (
            <SelectItem key={item} value={item}>
              {ITEM_TYPE_INFO[item].label} ({counts.get(item)})
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
