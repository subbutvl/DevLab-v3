import { memo, useMemo } from "react";
import { versionLabel, type ContextGroup } from "@/core/context/compare";
import type { ContextFile } from "@/core/context/find";
import { basename, relDirname } from "@/core/paths";
import { cn } from "@/lib/utils";
import { pluralize } from "@/lib/utils/format";
import { ITEM_TYPE_INFO } from "./itemTypes";
import { useRowList, type RowHandlers } from "./useRowList";

const ROW_HEIGHT = 40;

type GroupRowData =
  { kind: "group"; group: ContextGroup } | { kind: "file"; file: ContextFile; label: string };

export interface GroupListProps {
  groups: readonly ContextGroup[];
  selected: string | null;
  onSelect: (key: string) => void;
}

/** Groups of identical and similar files, virtualized. Enter compares a file. */
export function GroupList({ groups, selected, onSelect }: GroupListProps) {
  const rows = useMemo<GroupRowData[]>(
    () =>
      groups.flatMap((group): GroupRowData[] => [
        { kind: "group", group },
        ...group.versions.flatMap((version, index) =>
          version.files.map((file, position): GroupRowData => ({
            kind: "file",
            file,
            label: versionLabel(version, index === 0, position === 0),
          })),
        ),
      ]),
    [groups],
  );
  const keys = useMemo(
    () => rows.map((row) => (row.kind === "file" ? row.file.key : null)),
    [rows],
  );
  const { scroller, virtualizer, active, handlers } = useRowList(keys, {
    rowHeight: ROW_HEIGHT,
    selected,
    onSelect,
  });

  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
      <div
        role="grid"
        aria-label="Similar files"
        aria-rowcount={rows.length}
        className="relative"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map(({ index, key, start }) => {
          const row = rows[index];
          if (!row) return null;
          return row.kind === "group" ? (
            <GroupHeading key={key} group={row.group} index={index} top={start} />
          ) : (
            <FileRow
              key={key}
              file={row.file}
              label={row.label}
              index={index}
              top={start}
              active={index === active}
              selected={row.file.key === selected}
              handlers={handlers}
            />
          );
        })}
      </div>
    </div>
  );
}

const rowClass = "absolute inset-x-0 top-0 flex h-10 items-center gap-2 px-3 text-small";

interface GroupHeadingProps {
  group: ContextGroup;
  index: number;
  /** Distance from the top, in px. */
  top: number;
}

const GroupHeading = memo(function GroupHeading({ group, index, top }: GroupHeadingProps) {
  const { label, Icon } = ITEM_TYPE_INFO[group.type];
  const name = basename(group.versions[0]?.files[0]?.path ?? "");
  return (
    <div
      role="row"
      aria-rowindex={index + 1}
      style={{ transform: `translateY(${String(top)}px)` }}
      className={cn(rowClass, "border-b bg-muted/40")}
    >
      <span role="rowheader" className="flex min-w-0 flex-1 items-center gap-2">
        <span title={label} className="shrink-0">
          <Icon role="img" aria-label={label} className="size-4 text-muted-foreground" />
        </span>
        <span className="truncate font-mono font-medium">{name}</span>
      </span>
      <span role="gridcell" className="shrink-0 text-caption text-muted-foreground tabular-nums">
        {pluralize(group.fileCount, "file")}, {pluralize(group.versions.length, "version")}
      </span>
    </div>
  );
});

interface FileRowProps {
  file: ContextFile;
  label: string;
  index: number;
  /** Distance from the top, in px. */
  top: number;
  /** The one row in the tab order. */
  active: boolean;
  /** It's being compared. */
  selected: boolean;
  handlers: RowHandlers;
}

const FileRow = memo(function FileRow(props: FileRowProps) {
  const { file, label, index, top, active, selected, handlers } = props;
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
        rowClass,
        "cursor-pointer pl-9 outline-none hover:bg-muted/60 focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset",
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
      <span role="gridcell" className="flex min-w-0 flex-1 flex-col" title={file.path}>
        <span className="truncate">{file.project.name}</span>
        <span className="truncate font-mono text-caption text-muted-foreground">
          {folder ? `${folder}/` : ""}
          {basename(file.path)}
        </span>
      </span>
      <span role="gridcell" className="shrink-0 text-caption text-muted-foreground tabular-nums">
        {label}
      </span>
    </div>
  );
});
