import { History } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { shortHash } from "@/core/git/history";
import { DiffView } from "@/features/git";
import { cn } from "@/lib/utils";
import { formatDateTime, formatRelativeTime } from "@/lib/utils/format";
import { useFileDiff, useFileHistory } from "./useLibrary";

export interface ItemHistoryProps {
  /** Below `items/`. Give each file its own `key`. */
  path: string;
}

/** The commits that changed a file, and what one of them changed. Read-only. */
export function ItemHistory({ path }: ItemHistoryProps) {
  const history = useFileHistory(path);
  const [chosen, setChosen] = useState<string | null>(null);
  const commits = history.data?.commits ?? [];
  const hash = chosen ?? commits[0]?.hash ?? null;
  const diff = useFileDiff(path, hash);

  if (history.isError) {
    return (
      <ErrorPanel
        title="Couldn't read the history"
        error={history.error}
        onRetry={() => void history.refetch()}
      />
    );
  }
  if (!history.data) {
    return (
      <div role="status" aria-label="Loading the history" className="p-4">
        <div className="h-24 animate-pulse rounded-lg bg-muted" />
      </div>
    );
  }
  if (commits.length === 0) {
    return (
      <EmptyState
        icon={History}
        title="No history yet"
        hint="This file hasn't been committed to the library's repository yet."
      />
    );
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="max-h-1/3 shrink-0 overflow-auto border-b">
        <ul aria-label="Commits">
          {commits.map((commit) => (
            <li key={commit.hash}>
              <button
                type="button"
                aria-current={commit.hash === hash}
                className={cn(
                  "flex h-8 w-full items-center gap-2 px-3 text-left text-small outline-none hover:bg-muted/60 focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset",
                  commit.hash === hash && "bg-muted",
                )}
                onClick={() => {
                  setChosen(commit.hash);
                }}
              >
                <span className="min-w-0 flex-1 truncate">{commit.subject || "(no message)"}</span>
                <span
                  className="shrink-0 text-caption text-muted-foreground"
                  title={formatDateTime(commit.date)}
                >
                  {commit.author}, {formatRelativeTime(commit.date)}
                </span>
                <span className="shrink-0 font-mono text-caption text-muted-foreground">
                  {shortHash(commit.hash)}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {history.data.more ? (
          <p className="px-3 py-1 text-caption text-muted-foreground">
            Only the newest {commits.length} are listed.
          </p>
        ) : null}
      </div>
      <DiffView
        path={path.split("/").slice(3).join("/")}
        original={null}
        note={hash === null ? "" : shortHash(hash)}
        id={hash ?? ""}
        query={diff}
        blocked={null}
        handOff={null}
      />
    </div>
  );
}
