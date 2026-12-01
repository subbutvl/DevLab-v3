import type { KitEntry } from "@/core/kits/kit";
import type { LibraryItem } from "@/core/library/item";

/** Why the library doesn't have this file, or null. */
export function missingProblem(entry: KitEntry, items: readonly LibraryItem[]): string | null {
  const item = items.find(({ id }) => id === entry.itemId);
  if (!item) return "This item isn't in the library.";
  const found = item.files.some(({ path }) => path === entry.file);
  return found ? null : "The item doesn't have this file.";
}
