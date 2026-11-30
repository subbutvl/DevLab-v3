import { useMemo } from "react";
import type { ContextFile } from "@/core/context/find";
import { CONTEXT_ROW_HEIGHT, ContextRow } from "./ContextRow";
import { useRowList } from "./useRowList";

export interface ContextListProps {
  files: readonly ContextFile[];
  /** The file whose preview is shown. */
  selected: string | null;
  onSelect: (key: string) => void;
}

/** The files, virtualized. The arrow keys move, and Enter shows the preview. */
export function ContextList({ files, selected, onSelect }: ContextListProps) {
  const keys = useMemo(() => files.map((file) => file.key), [files]);
  const { scroller, virtualizer, active, handlers } = useRowList(keys, {
    rowHeight: CONTEXT_ROW_HEIGHT,
    selected,
    onSelect,
  });

  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
      <div
        role="grid"
        aria-label="AI context files"
        aria-rowcount={files.length}
        className="relative"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map(({ index, key, start }) => {
          const file = files[index];
          return file ? (
            <ContextRow
              key={key}
              file={file}
              index={index}
              top={start}
              active={index === active}
              selected={file.key === selected}
              handlers={handlers}
            />
          ) : null;
        })}
      </div>
    </div>
  );
}
