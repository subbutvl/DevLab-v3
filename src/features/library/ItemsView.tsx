import { BookOpen, FolderOpen, LibraryBig, SearchX, Unlink } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { Button } from "@/components/ui/button";
import type { ItemType } from "@/core/context/patterns";
import { filterItems, type LibraryItem } from "@/core/library/item";
import { revealLibrary, type LibraryState } from "@/lib/ipc/library";
import { pluralize } from "@/lib/utils/format";
import { REVEAL_LABEL } from "@/lib/utils/platform";
import { toastError } from "@/lib/utils/toast";
import { FilterBar } from "./FilterBar";
import { ItemList } from "./ItemList";
import { ItemPane } from "./ItemPane";
import { SetupPanel } from "./SetupPanel";
import { useFolderAction, useItems, useLibraryState } from "./useLibrary";

/** The user's library (SPEC-phase-3.md §4), or how to set it up. */
export function ItemsView() {
  const state = useLibraryState();
  if (state.isError) {
    return (
      <ErrorPanel
        title="Couldn't read the library"
        error={state.error}
        onRetry={() => void state.refetch()}
      />
    );
  }
  if (state.data === undefined) return <Loading />;
  if (state.data === null || state.data.problem) return <SetupPanel library={state.data} />;
  return <Library library={state.data} />;
}

function Loading() {
  return (
    <div role="status" aria-label="Loading the library" className="p-4">
      <div className="h-40 w-80 animate-pulse rounded-lg bg-muted" />
    </div>
  );
}

function countTypes(items: readonly LibraryItem[]): ReadonlyMap<ItemType, number> {
  const counts = new Map<ItemType, number>();
  for (const { type } of items) counts.set(type, (counts.get(type) ?? 0) + 1);
  return counts;
}

function Library({ library }: { library: LibraryState }) {
  const query = useItems();
  const [search, setSearch] = useState("");
  const [wantedType, setWantedType] = useState<ItemType | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const items = query.data?.items;
  const counts = useMemo(() => countTypes(items ?? []), [items]);
  // The last item of the chosen type may have been deleted.
  const type = wantedType !== null && counts.has(wantedType) ? wantedType : null;
  const visible = useMemo(
    () => filterItems(items ?? [], { query: search, type }),
    [items, search, type],
  );
  const selected = items?.find((item) => item.id === selectedId);

  let list: ReactNode;
  if (query.isError) {
    list = (
      <ErrorPanel
        title="Couldn't read the items"
        error={query.error}
        onRetry={() => void query.refetch()}
      />
    );
  } else if (!items) {
    list = <Loading />;
  } else if (items.length === 0) {
    list = (
      <EmptyState
        icon={LibraryBig}
        title="Your library is empty"
        hint="Choose a file in “Found files”, then “Add to library…”."
      />
    );
  } else {
    list = (
      <>
        <FilterBar
          label="Search the library"
          placeholder="Search names and tags"
          query={search}
          onQueryChange={setSearch}
          type={type}
          onTypeChange={setWantedType}
          counts={counts}
          total={items.length}
        />
        <p role="status" className="sr-only">
          {pluralize(visible.length, "item")} shown
        </p>
        {query.data?.incomplete ? (
          <p className="border-b px-3 py-1.5 text-caption text-muted-foreground">
            Only the first {items.length} items are listed.
          </p>
        ) : null}
        {visible.length > 0 ? (
          <ItemList items={visible} selected={selected?.id ?? null} onSelect={setSelectedId} />
        ) : (
          <EmptyState
            icon={SearchX}
            title="Nothing matches"
            hint="Change the search or the type."
          />
        )}
      </>
    );
  }

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex w-2/5 min-w-80 shrink-0 flex-col border-r">
        <FolderBar library={library} />
        {list}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        {selected ? (
          <ItemPane key={selected.id} item={selected} />
        ) : items && items.length > 0 ? (
          <EmptyState icon={BookOpen} title="No item selected" hint="Choose an item to see it." />
        ) : null}
      </div>
    </div>
  );
}

function FolderBar({ library }: { library: LibraryState }) {
  const folder = useFolderAction();
  const [forgetting, setForgetting] = useState(false);
  return (
    <div className="flex min-h-11 items-center gap-1 border-b px-3 py-1.5">
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-small font-medium">{library.name}</h2>
        <p className="truncate font-mono text-caption text-muted-foreground" title={library.path}>
          {library.path}
        </p>
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        title={REVEAL_LABEL}
        aria-label={REVEAL_LABEL}
        onClick={() => {
          revealLibrary().catch((error: unknown) => {
            toastError("Couldn't show the folder", error);
          });
        }}
      >
        <FolderOpen aria-hidden />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        title="Use another library…"
        aria-label="Use another library"
        disabled={folder.isPending}
        onClick={() => {
          setForgetting(true);
        }}
      >
        <Unlink aria-hidden />
      </Button>
      {forgetting ? (
        <ConfirmDialog
          title="Stop using this library?"
          confirmLabel="Stop using it"
          variant="default"
          onConfirm={() => {
            folder.mutate("forget");
          }}
          onClose={() => {
            setForgetting(false);
          }}
        >
          <p>Its folder and files don't change. You can choose it again at any time.</p>
          <p className="font-mono break-all text-foreground">{library.path}</p>
        </ConfirmDialog>
      ) : null}
    </div>
  );
}
