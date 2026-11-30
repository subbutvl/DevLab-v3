import { useMemo, type KeyboardEvent } from "react";
import type { Project } from "@/core/types";

const PAGE_ROWS = 10;

/** What a table row can ask for. */
export interface RowHandlers {
  /** The row got the focus. */
  activate: (project: Project) => void;
  toggle: (project: Project) => void;
  open: (project: Project) => void;
  keyDown: (event: KeyboardEvent<HTMLDivElement>, project: Project, index: number) => void;
}

export interface RowHandlersInput {
  projects: Project[];
  selected: ReadonlySet<string>;
  onSelectedChange: (selected: ReadonlySet<string>) => void;
  onActivate: (id: string) => void;
  onOpen: (project: Project) => void;
  /** Focuses the row at this index. It has to be stable while scrolling. */
  moveTo: (index: number) => void;
}

/** Stays the same while the table scrolls, so rows that didn't change aren't rendered again. */
export function useRowHandlers(input: RowHandlersInput): RowHandlers {
  const { projects, selected, onSelectedChange, onActivate, onOpen, moveTo } = input;

  return useMemo(() => {
    const toggle = ({ id }: Project) => {
      const next = new Set(selected);
      if (!next.delete(id)) next.add(id);
      onSelectedChange(next);
    };

    return {
      activate: ({ id }) => {
        onActivate(id);
      },
      toggle,
      open: onOpen,
      keyDown: (event, project, index) => {
        if (event.target !== event.currentTarget) return; // a control inside the row, or its menu
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
          onSelectedChange(new Set(projects.map((item) => item.id)));
        } else if (event.ctrlKey || event.metaKey || event.altKey) {
          return;
        } else if (event.key === "ArrowDown") moveTo(index + 1);
        else if (event.key === "ArrowUp") moveTo(index - 1);
        else if (event.key === "PageDown") moveTo(index + PAGE_ROWS);
        else if (event.key === "PageUp") moveTo(index - PAGE_ROWS);
        else if (event.key === "Home") moveTo(0);
        else if (event.key === "End") moveTo(projects.length - 1);
        else if (event.key === "Enter") onOpen(project);
        else if (event.key === " ") toggle(project);
        else if (event.key === "Escape" && selected.size > 0) onSelectedChange(new Set());
        else return;
        event.preventDefault();
      },
    };
  }, [projects, selected, onSelectedChange, onActivate, onOpen, moveTo]);
}
