import { BookOpen, SearchX } from "lucide-react";
import { useMemo, useState } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { countTypes, filterContext, type ContextFile } from "@/core/context/find";
import type { ItemType } from "@/core/context/patterns";
import { pluralize } from "@/lib/utils/format";
import { ContextList } from "./ContextList";
import { ContextPreview } from "./ContextPreview";
import { FilterBar } from "./FilterBar";

/** The found files, with a search, a type filter and a preview. */
export function FilesView({ files }: { files: readonly ContextFile[] }) {
  const [query, setQuery] = useState("");
  const [wantedType, setWantedType] = useState<ItemType | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const counts = useMemo(() => countTypes(files), [files]);
  // After a refresh, the chosen type may have no files left.
  const type = wantedType !== null && counts.has(wantedType) ? wantedType : null;
  const visible = useMemo(() => filterContext(files, { query, type }), [files, query, type]);
  // Stays open while the filter hides it, and closes when the file is gone.
  const selected = files.find((file) => file.key === selectedKey);

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex w-2/5 min-w-80 shrink-0 flex-col border-r">
        <FilterBar
          label="Search the files"
          placeholder="Search paths and projects"
          query={query}
          onQueryChange={setQuery}
          type={type}
          onTypeChange={setWantedType}
          counts={counts}
          total={files.length}
        />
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
