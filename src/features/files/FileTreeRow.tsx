import {
  ChevronRight,
  CornerUpRight,
  File,
  Folder,
  FolderOpen,
  Loader2,
  type LucideIcon,
} from "lucide-react";
import { memo } from "react";
import type { EntryRow, TreeRow } from "@/core/files/tree";
import { cn } from "@/lib/utils";

export interface FileTreeRowProps {
  row: TreeRow;
  index: number;
  /** Distance from the top, in px. */
  top: number;
  /** The one row in the tab order. */
  active: boolean;
  /** Its preview is shown. */
  selected: boolean;
  /** Both have to stay the same while the tree scrolls. */
  onFocus: (index: number) => void;
  onSelect: (row: TreeRow) => void;
}

const INDENT = 12;
/** Lines notes up with the icons of entries, which come after an arrow. */
const NOTE_INDENT = 18;

function iconFor(row: EntryRow): LucideIcon {
  if (row.kind === "folder") return row.open ? FolderOpen : Folder;
  return row.kind === "link" ? CornerUpRight : File;
}

export const FileTreeRow = memo(function FileTreeRow(props: FileTreeRowProps) {
  const { row, index, top, active, selected, onFocus, onSelect } = props;
  const isEntry = row.type === "entry";
  const common = {
    role: "treeitem",
    "data-index": index,
    "aria-level": row.level,
    tabIndex: active ? 0 : -1,
    style: {
      transform: `translateY(${String(top)}px)`,
      paddingLeft: 8 + (row.level - 1) * INDENT + (isEntry ? 0 : NOTE_INDENT),
    },
    onFocus: () => {
      onFocus(index);
    },
    onClick: () => {
      onSelect(row);
    },
  };
  const className =
    "absolute inset-x-0 top-0 flex h-6.5 items-center gap-1 pr-2 text-small outline-none select-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset";

  if (!isEntry) {
    const isError = row.note === "error";
    return (
      <div
        {...common}
        aria-disabled={!isError}
        title={isError ? `${row.text} Click to try again.` : row.text}
        className={cn(
          className,
          "cursor-default",
          isError ? "cursor-pointer text-destructive" : "text-muted-foreground",
        )}
      >
        {row.note === "loading" ? (
          <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden />
        ) : null}
        <span className="truncate">{isError ? `${row.text} Try again` : row.text}</span>
      </div>
    );
  }

  const Icon = iconFor(row);
  return (
    <div
      {...common}
      aria-setsize={row.siblings}
      aria-posinset={row.position}
      aria-selected={selected}
      aria-expanded={row.kind === "folder" ? row.open : undefined}
      aria-label={
        row.kind === "link" ? `${row.name} (link)` : row.dimmed ? `${row.name} (ignored)` : row.name
      }
      title={row.name}
      className={cn(
        className,
        "cursor-pointer hover:bg-muted/60",
        selected && "bg-muted",
        row.dimmed && "text-muted-foreground italic",
      )}
    >
      <ChevronRight
        aria-hidden
        className={cn(
          "size-3.5 shrink-0 text-muted-foreground transition-transform",
          row.kind !== "folder" && "invisible",
          row.open && "rotate-90",
        )}
      />
      <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <span className="truncate font-mono">{row.name}</span>
    </div>
  );
});
