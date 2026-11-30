import { History } from "lucide-react";
import { useState, type ReactNode } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { SegmentedControl } from "@/components/common/SegmentedControl";
import { Button } from "@/components/ui/button";
import { CommitDetails } from "./CommitDetails";
import { CommitList } from "./CommitList";
import { useHistory } from "./useHistory";

export interface HistoryViewProps {
  projectPath: string;
  /** Offered when something can't be shown. */
  handOff: ReactNode;
}

type Scope = "current" | "all";

/** The commits with a branch graph, and one commit's details (SPEC-phase-2.md §6). */
export function HistoryView({ projectPath, handOff }: HistoryViewProps) {
  const [scope, setScope] = useState<Scope>("current");
  const [selected, setSelected] = useState<string | null>(null);
  const { start, pages, commits, graph, labels } = useHistory(projectPath, scope === "all");
  const error = start.error ?? (commits ? null : pages.error);

  let list: ReactNode;
  if (error) {
    list = (
      <div>
        <ErrorPanel
          title="Couldn't read the history"
          error={error}
          onRetry={() => void (start.isError ? start.refetch() : pages.refetch())}
        />
        <div className="px-4">{handOff}</div>
      </div>
    );
  } else if (!commits) {
    list = (
      <div role="status" aria-label="Loading the history" className="p-4">
        <div className="h-24 animate-pulse rounded-lg bg-muted" />
      </div>
    );
  } else if (commits.length === 0) {
    list = <EmptyState icon={History} title="No commits yet" hint="Commit something first." />;
  } else {
    const footer = pages.isFetchNextPageError ? (
      <ErrorPanel
        title="Couldn't load more commits"
        error={pages.error}
        onRetry={() => void pages.fetchNextPage()}
      />
    ) : pages.hasNextPage ? (
      <div className="flex justify-center p-2">
        <Button
          variant="outline"
          size="sm"
          // Stays focusable while it loads, so the keyboard focus isn't lost.
          aria-disabled={pages.isFetchingNextPage}
          onClick={() => {
            if (!pages.isFetchingNextPage) void pages.fetchNextPage();
          }}
        >
          {pages.isFetchingNextPage ? "Loading…" : "Load more"}
        </Button>
      </div>
    ) : null;
    list = (
      <CommitList
        commits={commits}
        graph={graph}
        labels={labels}
        selected={selected}
        onSelect={setSelected}
        footer={footer}
      />
    );
  }

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex w-1/2 min-w-0 shrink-0 flex-col border-r">
        <div className="flex min-h-10 items-center gap-2 border-b px-3 py-1.5">
          <SegmentedControl<Scope>
            label="Which commits"
            options={[
              { value: "current", label: "Current branch" },
              { value: "all", label: "All branches" },
            ]}
            value={scope}
            onChange={setScope}
          />
          {start.data?.incomplete ? (
            <p className="truncate text-caption text-muted-foreground">
              Only the 2,000 newest branches and tags are used.
            </p>
          ) : null}
        </div>
        {list}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        {selected !== null ? (
          <CommitDetails
            key={selected}
            projectPath={projectPath}
            hash={selected}
            labels={labels.get(selected)}
            onSelect={setSelected}
            handOff={handOff}
          />
        ) : commits && commits.length > 0 ? (
          <EmptyState
            icon={History}
            title="No commit selected"
            hint="Choose a commit to see what it changed."
          />
        ) : null}
      </div>
    </div>
  );
}
