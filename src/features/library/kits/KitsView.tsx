import { Package, PackagePlus, TriangleAlert } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { Button } from "@/components/ui/button";
import type { Kit, KitDetails } from "@/core/kits/kit";
import type { LibraryState } from "@/lib/ipc/library";
import { cn } from "@/lib/utils";
import { pluralize } from "@/lib/utils/format";
import { LibraryGate, LibraryLoading } from "../LibraryGate";
import { useItems } from "../useLibrary";
import { useRowList } from "../useRowList";
import { ApplyView } from "./ApplyView";
import { KitDialog } from "./KitDialog";
import { KitPane } from "./KitPane";
import { useKits } from "./useKits";

const ROW_HEIGHT = 40;

/** The library's kits, and applying one to a project (SPEC-phase-3.md §6). */
export function KitsView() {
  return <LibraryGate>{(library) => <Kits key={library.path} library={library} />}</LibraryGate>;
}

function Kits({ library }: { library: LibraryState }) {
  const query = useKits();
  const items = useItems();
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  /** As it was when applying started: a refresh must not change it. */
  const [applying, setApplying] = useState<{ slug: string; details: KitDetails } | null>(null);
  const [creating, setCreating] = useState(false);

  if (applying) {
    return (
      <ApplyView
        source={{
          key: applying.slug,
          kit: applying.details,
          kitOf: () => applying.slug,
          isUpdate: false,
        }}
        library={library}
        onClose={() => {
          setApplying(null);
        }}
      />
    );
  }

  const kits = query.data?.kits;
  const selected = kits?.find((kit) => kit.slug === selectedSlug);
  let list: ReactNode;
  const failed = [query, items].find((found) => found.isError);
  if (failed) {
    list = (
      <ErrorPanel
        title="Couldn't read the kits"
        error={failed.error}
        onRetry={() => void failed.refetch()}
      />
    );
  } else if (!kits || !items.data) {
    list = <LibraryLoading />;
  } else if (kits.length === 0) {
    list = (
      <EmptyState
        icon={Package}
        title="No kits yet"
        hint="A kit is a set of files from your library that you can apply to projects together."
      />
    );
  } else {
    list = (
      <>
        {query.data?.incomplete ? (
          <p className="border-b px-3 py-1.5 text-caption text-muted-foreground">
            Only the first {kits.length} kits are listed.
          </p>
        ) : null}
        <KitList kits={kits} selected={selected?.slug ?? null} onSelect={setSelectedSlug} />
      </>
    );
  }

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex w-2/5 min-w-80 shrink-0 flex-col border-r">
        <div className="flex min-h-11 items-center justify-between gap-2 border-b px-3 py-1.5">
          <h2 className="truncate text-small font-medium">Kits</h2>
          <Button
            variant="outline"
            size="sm"
            disabled={!items.data || !kits}
            onClick={() => {
              setCreating(true);
            }}
          >
            <PackagePlus aria-hidden />
            New kit…
          </Button>
        </div>
        {list}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        {selected && items.data ? (
          <KitPane
            key={selected.slug}
            kit={selected}
            items={items.data.items}
            onApply={(details) => {
              setApplying({ slug: selected.slug, details });
            }}
          />
        ) : kits && kits.length > 0 ? (
          <EmptyState
            icon={Package}
            title="No kit selected"
            hint="Choose a kit to see its files."
          />
        ) : null}
      </div>
      {creating && items.data ? (
        <KitDialog
          kit={null}
          items={items.data.items}
          onSaved={setSelectedSlug}
          onClose={() => {
            setCreating(false);
          }}
        />
      ) : null}
    </div>
  );
}

interface KitListProps {
  kits: readonly Kit[];
  selected: string | null;
  onSelect: (slug: string) => void;
}

function KitList({ kits, selected, onSelect }: KitListProps) {
  const keys = useMemo(() => kits.map((kit) => kit.slug), [kits]);
  const { scroller, virtualizer, active, handlers } = useRowList(keys, {
    rowHeight: ROW_HEIGHT,
    selected,
    onSelect,
  });
  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
      <div
        role="grid"
        aria-label="Kits"
        aria-rowcount={kits.length}
        className="relative"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map(({ index, key, start }) => {
          const kit = kits[index];
          return kit ? (
            <div
              key={key}
              role="row"
              data-index={index}
              aria-rowindex={index + 1}
              aria-selected={kit.slug === selected}
              tabIndex={index === active ? 0 : -1}
              style={{ transform: `translateY(${String(start)}px)` }}
              className={cn(
                "absolute inset-x-0 top-0 flex h-10 cursor-pointer items-center gap-2 px-3 text-small outline-none hover:bg-muted/60 focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset",
                kit.slug === selected && "bg-muted",
              )}
              onFocus={() => {
                handlers.onFocus(kit.slug);
              }}
              onKeyDown={(event) => {
                handlers.onKeyDown(event, index);
              }}
              onClick={() => {
                handlers.onSelect(kit.slug);
              }}
            >
              <span role="gridcell" className="flex min-w-0 flex-1 flex-col">
                <span className="truncate" title={kit.name}>
                  {kit.name}
                </span>
                <span className="truncate text-caption text-muted-foreground">
                  {kit.details
                    ? kit.details.description || pluralize(kit.details.items.length, "file")
                    : `kits/${kit.slug}.json`}
                </span>
              </span>
              {kit.details === null ? (
                <span
                  role="gridcell"
                  className="flex shrink-0 items-center gap-1 text-caption text-amber-800 dark:text-amber-400"
                >
                  <TriangleAlert className="size-3.5" aria-hidden />
                  Not valid
                </span>
              ) : null}
            </div>
          ) : null;
        })}
      </div>
    </div>
  );
}
