import { memo, type KeyboardEvent } from "react";
import { CopyButton } from "@/components/common/CopyButton";
import type { GraphRow } from "@/core/git/graph";
import { shortHash, type Label, type LogEntry } from "@/core/git/history";
import { cn } from "@/lib/utils";
import { formatDateTime, formatRelativeTime } from "@/lib/utils/format";
import { CommitGraph } from "./CommitGraph";
import { CommitLabel } from "./CommitLabel";

/** They have to stay the same while the list scrolls. */
export interface CommitRowHandlers {
  onFocus: (index: number) => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>, index: number) => void;
  onSelect: (hash: string) => void;
}

export interface CommitRowProps {
  commit: LogEntry;
  graph: GraphRow;
  graphWidth: number;
  labels: readonly Label[] | undefined;
  index: number;
  /** Distance from the top, in px. */
  top: number;
  /** The one row in the tab order. */
  active: boolean;
  /** Its details are shown. */
  selected: boolean;
  handlers: CommitRowHandlers;
}

export const CommitRow = memo(function CommitRow(props: CommitRowProps) {
  const { commit, graph, graphWidth, labels = [], index, top, active, selected, handlers } = props;
  const tabIndex = active ? 0 : -1;
  // The details list all of them.
  const [first, ...more] = labels;
  return (
    <div
      role="row"
      data-index={index}
      aria-rowindex={index + 1}
      aria-selected={selected}
      tabIndex={tabIndex}
      style={{ transform: `translateY(${String(top)}px)` }}
      className={cn(
        "absolute inset-x-0 top-0 flex h-7 cursor-pointer items-center gap-2 pr-1 pl-2 text-small outline-none hover:bg-muted/60 focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset",
        selected && "bg-muted",
      )}
      onFocus={() => {
        handlers.onFocus(index);
      }}
      onKeyDown={(event) => {
        handlers.onKeyDown(event, index);
      }}
      onClick={({ target }) => {
        if (target instanceof Element && target.closest("button") === null) {
          handlers.onSelect(commit.hash);
        }
      }}
    >
      <CommitGraph row={graph} width={graphWidth} />
      <span role="gridcell" className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
        {first ? (
          <span className="flex max-w-28 shrink-0">
            <CommitLabel label={first} />
          </span>
        ) : null}
        {more.length > 0 ? (
          <span
            title={more.map((label) => label.name).join("\n")}
            className="shrink-0 text-caption text-muted-foreground"
          >
            +{more.length}
          </span>
        ) : null}
        <span className="truncate" title={commit.subject}>
          {commit.subject === "" ? "(no message)" : commit.subject}
        </span>
      </span>
      <span
        role="gridcell"
        className="hidden w-20 shrink-0 truncate text-caption text-muted-foreground @lg:block"
        title={commit.author}
      >
        {commit.author}
      </span>
      <span
        role="gridcell"
        className="w-14 shrink-0 truncate text-right text-caption text-muted-foreground"
        title={formatDateTime(commit.date)}
      >
        {formatRelativeTime(commit.date)}
      </span>
      <span
        role="gridcell"
        className="flex shrink-0 items-center font-mono text-caption text-muted-foreground"
      >
        {shortHash(commit.hash)}
        <CopyButton
          label={`Copy ${shortHash(commit.hash)}`}
          text={commit.hash}
          tabIndex={tabIndex}
        />
      </span>
    </div>
  );
});
