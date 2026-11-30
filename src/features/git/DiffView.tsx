import type { UseQueryResult } from "@tanstack/react-query";
import { FileDiff } from "lucide-react";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { DiffLines } from "./DiffLines";
import type { ShownDiff } from "./queries";

export interface DiffViewProps {
  path: string;
  /** The path before a rename or copy. */
  original: string | null;
  /** Shown next to the path. */
  note: string;
  /** Changes with the diff, so that a new one starts at its top. */
  id: string;
  query: UseQueryResult<ShownDiff>;
  /** Why the file needs another program, or null. */
  blocked: string | null;
  handOff: ReactNode;
}

/** The read-only diff of one file, with its name. */
export function DiffView(props: DiffViewProps) {
  const { path, original, note, id, query, blocked, handOff } = props;
  const { data } = query;
  const diff = data?.kind === "text" ? data.diff : null;

  let body: ReactNode;
  if (blocked !== null) {
    body = (
      <EmptyState
        icon={FileDiff}
        title="This needs another program"
        hint={`${blocked}.`}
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
    body = <DiffLines key={id} diff={data.diff} label={`Diff of ${path}`} />;
  }

  return (
    <section aria-label="Diff" className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-10 items-center gap-2 border-b px-3 py-1.5">
        <h2 className="truncate font-mono text-small" title={path}>
          {original ? `${original} → ${path}` : path}
        </h2>
        <span className="shrink-0 text-caption text-muted-foreground">{note}</span>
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
