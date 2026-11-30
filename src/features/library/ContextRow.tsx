import { memo, type KeyboardEvent } from "react";
import type { ContextFile } from "@/core/context/find";
import { basename, relDirname } from "@/core/paths";
import { cn } from "@/lib/utils";
import { formatBytes, formatDateTime, formatRelativeTime } from "@/lib/utils/format";
import { ITEM_TYPE_INFO } from "./itemTypes";

/** They have to stay the same while the list scrolls. */
export interface ContextRowHandlers {
  onFocus: (key: string) => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>, index: number) => void;
  onSelect: (key: string) => void;
}

export interface ContextRowProps {
  file: ContextFile;
  index: number;
  /** Distance from the top, in px. */
  top: number;
  /** The one row in the tab order. */
  active: boolean;
  /** Its preview is shown. */
  selected: boolean;
  handlers: ContextRowHandlers;
}

export const CONTEXT_ROW_HEIGHT = 40;

export const ContextRow = memo(function ContextRow(props: ContextRowProps) {
  const { file, index, top, active, selected, handlers } = props;
  const { label, Icon } = ITEM_TYPE_INFO[file.type];
  const folder = relDirname(file.path);
  return (
    <div
      role="row"
      data-index={index}
      aria-rowindex={index + 1}
      aria-selected={selected}
      tabIndex={active ? 0 : -1}
      style={{ transform: `translateY(${String(top)}px)` }}
      className={cn(
        "absolute inset-x-0 top-0 flex h-10 cursor-pointer items-center gap-2 px-3 text-small outline-none hover:bg-muted/60 focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset",
        selected && "bg-muted",
      )}
      onFocus={() => {
        handlers.onFocus(file.key);
      }}
      onKeyDown={(event) => {
        handlers.onKeyDown(event, index);
      }}
      onClick={() => {
        handlers.onSelect(file.key);
      }}
    >
      <span role="gridcell" title={label} className="shrink-0">
        <Icon role="img" aria-label={label} className="size-4 text-muted-foreground" />
      </span>
      <span role="gridcell" className="flex min-w-0 flex-1 flex-col" title={file.path}>
        <span className="truncate font-mono">{basename(file.path)}</span>
        <span className="truncate text-caption text-muted-foreground">
          {file.project.name}
          {folder ? <span className="font-mono">{` · ${folder}`}</span> : null}
        </span>
      </span>
      <span
        role="gridcell"
        className="flex shrink-0 flex-col items-end text-caption text-muted-foreground tabular-nums"
      >
        <span title={formatDateTime(file.modifiedAt)}>{formatRelativeTime(file.modifiedAt)}</span>
        <span>{formatBytes(file.sizeBytes)}</span>
      </span>
    </div>
  );
});
