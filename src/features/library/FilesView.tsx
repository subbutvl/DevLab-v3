import { BookOpen, SearchX } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { countTypes, filterContext, type ContextFile } from "@/core/context/find";
import { ITEM_TYPES } from "@/core/context/patterns";
import { pluralize } from "@/lib/utils/format";
import { ContextList } from "./ContextList";
import { ContextPreview } from "./ContextPreview";
import { ITEM_TYPE_INFO } from "./itemTypes";

const ALL_TYPES = "all";

/** The found files, with a search, a type filter and a preview. */
export function FilesView({ files }: { files: readonly ContextFile[] }) {
  const typeLabel = useId();
  const [query, setQuery] = useState("");
  const [typeText, setTypeText] = useState<string>(ALL_TYPES);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const counts = useMemo(() => countTypes(files), [files]);
  const types = ITEM_TYPES.filter((type) => counts.has(type));
  // After a refresh, the chosen type may have no files left.
  const type = ITEM_TYPES.find((item) => item === typeText && counts.has(item)) ?? null;
  const visible = useMemo(() => filterContext(files, { query, type }), [files, query, type]);
  // Stays open while the filter hides it, and closes when the file is gone.
  const selected = files.find((file) => file.key === selectedKey);

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex w-2/5 min-w-80 shrink-0 flex-col border-r">
        <div className="flex gap-2 border-b p-2">
          <Input
            type="search"
            aria-label="Search the files"
            placeholder="Search paths and projects"
            className="min-w-0 flex-1"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
            }}
          />
          <span id={typeLabel} className="sr-only">
            Type
          </span>
          <Select value={type ?? ALL_TYPES} onValueChange={setTypeText}>
            <SelectTrigger size="sm" aria-labelledby={typeLabel} className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_TYPES}>All types ({files.length})</SelectItem>
              {types.map((item) => (
                <SelectItem key={item} value={item}>
                  {ITEM_TYPE_INFO[item].label} ({counts.get(item)})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <p role="status" className="sr-only">
          {pluralize(visible.length, "file")} shown
        </p>
        {visible.length > 0 ? (
          <ContextList files={visible} selected={selected?.key ?? null} onSelect={setSelectedKey} />
        ) : (
          <EmptyState
            icon={SearchX}
            title="Nothing matches"
            hint="Change the search or the type."
          />
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        {selected ? (
          <ContextPreview key={selected.key} file={selected} />
        ) : (
          <EmptyState
            icon={BookOpen}
            title="No file selected"
            hint="Choose a file to see what it says."
          />
        )}
      </div>
    </div>
  );
}
