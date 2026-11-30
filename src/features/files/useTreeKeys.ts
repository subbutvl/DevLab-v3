import { useRef, type KeyboardEvent } from "react";
import { findByTyping, type EntryRow, type TreeRow } from "@/core/files/tree";

/** Letters typed within this time are one search. */
const TYPING_MS = 700;

export interface TreeKeysInput {
  rows: readonly TreeRow[];
  activeIndex: number;
  moveTo: (index: number) => void;
  onToggle: (row: EntryRow) => void;
  /** Enter: opens the file or folder, or tries again after an error. */
  onSelect: (row: TreeRow) => void;
  onRename: (row: EntryRow) => void;
  onTrash: (row: EntryRow) => void;
}

/** The keyboard of the ARIA tree pattern. */
export function useTreeKeys(input: TreeKeysInput) {
  const { rows, activeIndex, moveTo, onToggle, onSelect, onRename, onTrash } = input;
  const typed = useRef({ text: "", at: -Infinity });

  const typeAhead = (key: string): boolean => {
    const now = Date.now();
    const recent = now - typed.current.at < TYPING_MS ? typed.current.text : "";
    if (key === " " && recent === "") return false;
    typed.current = { text: recent + key, at: now };
    const found = findByTyping(rows, activeIndex, typed.current.text);
    if (found !== null) moveTo(found);
    return true;
  };

  const moveRight = (row: TreeRow) => {
    if (row.type !== "entry" || row.kind !== "folder") return;
    if (row.open) moveTo(activeIndex + 1);
    else onToggle(row);
  };

  const moveLeft = (row: TreeRow) => {
    if (row.type === "entry" && row.open) {
      onToggle(row);
      return;
    }
    for (let index = activeIndex - 1; index >= 0; index -= 1) {
      const above = rows[index];
      if (above && above.level < row.level) {
        moveTo(index);
        return;
      }
    }
  };

  return (event: KeyboardEvent<HTMLElement>) => {
    const row = rows[activeIndex];
    if (!row || event.ctrlKey || event.metaKey || event.altKey) return;
    // Moving starts a new search. Shift is part of typing capital letters.
    if (event.key.length > 1 && event.key !== "Shift") typed.current.text = "";
    if (event.key === "ArrowDown") moveTo(activeIndex + 1);
    else if (event.key === "ArrowUp") moveTo(activeIndex - 1);
    else if (event.key === "Home") moveTo(0);
    else if (event.key === "End") moveTo(rows.length - 1);
    else if (event.key === "ArrowRight") moveRight(row);
    else if (event.key === "ArrowLeft") moveLeft(row);
    else if (event.key === "Enter") onSelect(row);
    else if (event.key === "F2" && row.type === "entry") onRename(row);
    else if (event.key === "Delete" && row.type === "entry") onTrash(row);
    else if (event.key.length !== 1 || !typeAhead(event.key)) return;
    event.preventDefault();
    event.stopPropagation(); // "/" is also the shortcut for the search on the dashboard
  };
}
