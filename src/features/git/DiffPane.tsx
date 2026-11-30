import { FileDiff } from "lucide-react";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import type { ChangeItem } from "@/core/git/changes";
import { GROUP_LABELS } from "./changeLabels";
import { DiffLines } from "./DiffLines";
import { useDiff } from "./queries";

export interface DiffPaneProps {
  projectPath: string;
  item: ChangeItem;
  /** Offered when DevLab can't show or change the file. */
  handOff: ReactNode;
}

/** The diff of one changed file. */
export function DiffPane({ projectPath, item, handOff }: DiffPaneProps) {
  const query = useDiff(projectPath, item);
  const { data } = query;
  const diff = data?.kind === "text" ? data.diff : null;

  let body: ReactNode;
  if (item.blocked !== null) {
    body = (
      <EmptyState
        icon={FileDiff}
        title="This needs another program"
        hint={`${item.blocked}.`}
        action={handOff}
      />
    );
  } else if (query.isError) {
    body = (
      <ErrorPanel
        title="Couldn't read the diff"
        error={query.error}
        onRetry={() => void query.refetch()}
      />
    );
  } else if (!data) {
    body = (
      <div role="status" aria-label="Loading the diff" className="flex flex-col gap-2 p-4">
        <div className="h-4 w-1/2 animate-pulse rounded-md bg-muted" />
        <div className="h-4 w-1/3 animate-pulse rounded-md bg-muted" />
      </div>
    );
  } else if (data.kind === "message") {
    body = <EmptyState icon={FileDiff} title="No diff" hint={data.text} action={handOff} />;
  } else if (data.diff.binary) {
    body = (
      <EmptyState
        icon={FileDiff}
        title="Not a text file"
        hint="Its changes can't be shown as text."
        action={handOff}
      />
    );
  } else if (data.diff.lines.length === 0) {
    body = (
      <EmptyState
        icon={FileDiff}
        title="No lines to show"
        hint="The file is empty, or only something other than its text changed."
      />
    );
  } else {
    body = <DiffLines key={item.key} diff={data.diff} label={`Diff of ${item.path}`} />;
  }

  return (
    <section aria-label="Diff" className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-10 items-center gap-2 border-b px-3 py-1.5">
        <h2 className="truncate font-mono text-small" title={item.path}>
          {item.original ? `${item.original} → ${item.path}` : item.path}
        </h2>
        <span className="shrink-0 text-caption text-muted-foreground">
          {GROUP_LABELS[item.group]}
        </span>
        {diff && !diff.binary ? (
          <span className="ml-auto shrink-0 text-caption tabular-nums">
            <span className="text-emerald-700 dark:text-emerald-400">+{diff.added}</span>{" "}
            <span className="text-rose-700 dark:text-rose-400">-{diff.deleted}</span>
          </span>
        ) : null}
      </div>
      {diff?.truncated ? (
        <div
          role="status"
          className="flex items-center justify-between gap-2 border-b bg-muted/40 px-3 py-1.5 text-small"
        >
          This diff is very long. Only its beginning is shown.
          {handOff}
        </div>
      ) : null}
      <div className="min-h-0 flex-1 overflow-auto">{body}</div>
    </section>
  );
}
