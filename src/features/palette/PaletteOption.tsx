import { Pin, SquareChevronRight, Star } from "lucide-react";
import { StackIcons } from "@/components/common/StackIcons";
import type { PaletteCommand, PaletteEntry } from "@/core/palette";
import { cn } from "@/lib/utils";

export interface PaletteOptionProps {
  id: string;
  entry: PaletteEntry<PaletteCommand>;
  active: boolean;
  onHover: () => void;
  onSelect: () => void;
}

export function PaletteOption({ id, entry, active, onHover, onSelect }: PaletteOptionProps) {
  return (
    <div
      id={id}
      role="option"
      aria-selected={active}
      className={cn(
        "flex h-8 cursor-pointer items-center gap-2 rounded-md px-2 text-body",
        active && "bg-muted",
      )}
      // Not "mouseenter": that also fires when the list scrolls under a still pointer.
      onMouseMove={active ? undefined : onHover}
      onMouseDown={(event) => {
        event.preventDefault(); // keep the focus in the field
      }}
      onClick={onSelect}
    >
      {entry.kind === "command" ? (
        <>
          <SquareChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="truncate">{entry.command.label}</span>
          <span className="ml-auto text-caption text-muted-foreground">Command</span>
        </>
      ) : (
        <>
          <StackIcons stacks={entry.project.stacks} max={1} />
          <span className="shrink-0 font-mono">{entry.project.name}</span>
          {entry.project.pinned ? (
            <Pin role="img" aria-label="Pinned" className="size-3 shrink-0" />
          ) : null}
          {entry.project.favorite ? (
            <Star role="img" aria-label="Favorite" className="size-3 shrink-0 fill-current" />
          ) : null}
          <span
            className="ml-auto truncate pl-4 font-mono text-caption text-muted-foreground"
            title={entry.project.path}
          >
            {entry.project.path}
          </span>
        </>
      )}
    </div>
  );
}
