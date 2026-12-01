import { Plus, X } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { entryProblem, suggestTarget, type KitEntry } from "@/core/kits/kit";
import type { LibraryItem } from "@/core/library/item";
import { missingProblem } from "./missingProblem";

/** Search results that are shown. */
const MAX_RESULTS = 50;

export interface KitFilesProps {
  entries: readonly KitEntry[];
  items: readonly LibraryItem[];
  onChange: (entries: KitEntry[]) => void;
}

/** Edits the files of a kit and where they go. */
export function KitFiles({ entries, items, onChange }: KitFilesProps) {
  const id = useId();
  const [query, setQuery] = useState("");
  const all = useMemo(
    () =>
      items.flatMap((item) =>
        item.files.map(({ path }) => ({
          item,
          file: path,
          text: `${item.name} ${item.id}/${path}`.toLowerCase(),
        })),
      ),
    [items],
  );
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = all.filter(({ text }) => words.every((word) => text.includes(word)));

  return (
    <div className="flex min-h-40 shrink basis-[46vh] flex-col gap-2">
      <ul
        aria-label="Files in this kit"
        className="min-h-16 shrink grow overflow-y-auto rounded-md border"
      >
        {entries.length === 0 ? (
          <li className="p-2 text-small text-muted-foreground">
            No files yet. Add them from the list below.
          </li>
        ) : null}
        {entries.map((entry, index) => {
          const name = `${entry.itemId}/${entry.file}`;
          const problem = entryProblem(entry, entries.slice(0, index));
          const note = problem ?? missingProblem(entry, items);
          const noteId = `${id}-note-${String(index)}`;
          return (
            <li key={index} className="flex flex-col gap-0.5 border-b p-2 last:border-b-0">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-mono text-small" title={name}>
                  {name}
                </span>
                <Input
                  className="w-1/2 font-mono"
                  aria-label={`Path in the project for ${name}`}
                  aria-invalid={problem !== null}
                  aria-describedby={noteId}
                  value={entry.targetPath}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => {
                    const targetPath = event.target.value;
                    onChange(
                      entries.map((other, at) => (at === index ? { ...other, targetPath } : other)),
                    );
                  }}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  title="Remove from the kit"
                  aria-label={`Remove ${name} from the kit`}
                  onClick={() => {
                    onChange(entries.filter((_, at) => at !== index));
                  }}
                >
                  <X aria-hidden />
                </Button>
              </div>
              <p
                id={noteId}
                className={
                  problem
                    ? "text-caption text-destructive"
                    : "text-caption text-amber-800 dark:text-amber-400"
                }
              >
                {note}
              </p>
            </li>
          );
        })}
      </ul>
      <Input
        type="search"
        aria-label="Search files to add"
        placeholder="Search files to add"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
        }}
        onKeyDown={(event) => {
          // It must not save the kit.
          if (event.key === "Enter") event.preventDefault();
        }}
      />
      <ul aria-label="Files to add" className="h-28 shrink-0 overflow-y-auto rounded-md border">
        {found.slice(0, MAX_RESULTS).map(({ item, file }) => (
          <li key={`${item.id}/${file}`}>
            <button
              type="button"
              className="flex w-full items-center gap-2 px-2 py-1 text-left text-small outline-none hover:bg-muted/60 focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
              onClick={() => {
                const targetPath = suggestTarget(item, file);
                onChange([...entries, { itemId: item.id, file, targetPath }]);
              }}
            >
              <Plus className="size-3.5 shrink-0 text-muted-foreground" aria-label="Add" />
              <span className="shrink-0">{item.name}</span>
              <span className="min-w-0 truncate font-mono text-caption text-muted-foreground">
                {item.id}/{file}
              </span>
            </button>
          </li>
        ))}
        {found.length === 0 ? (
          <li className="p-2 text-small text-muted-foreground">
            {all.length === 0 ? "Your library has no files yet." : "Nothing matches."}
          </li>
        ) : null}
        {found.length > MAX_RESULTS ? (
          <li className="px-2 py-1 text-caption text-muted-foreground">
            And {found.length - MAX_RESULTS} more. Search to find them.
          </li>
        ) : null}
      </ul>
    </div>
  );
}
