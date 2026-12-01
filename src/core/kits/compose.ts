import type { LibraryItem } from "../library/item";
import { MAX_KIT_FILES, suggestTarget, type KitDetails, type KitEntry } from "./kit";

/**
 * Combines a kit and single items into one kit, only in memory, to apply them together
 * (SPEC-phase-4.md §5). It's previewed and applied like any other kit (ADR-0010).
 */

/** As long as the manifest allows. */
const MAX_SOURCE = 100;

/** Where the files of a single item go if it doesn't say. Kits can write settings there. */
const FOLDERS: Partial<Record<LibraryItem["type"], string>> = {
  "design-system": "docs/specs/design-system",
  "spec-template": "docs/specs",
};

export interface Composed {
  kit: KitDetails;
  /**
   * The slug of the kit that a path comes from, or the id of a single item. Only ids have
   * a "/", so they can't be confused.
   */
  kitOf: (path: string) => string;
  /** Why they can't be applied together, or null. */
  problem: string | null;
}

/** True if a manifest's `kit` is the id of a single item. */
export const isItemSource = (source: string) => source.includes("/");

interface Sourced {
  entry: KitEntry;
  source: string;
  name: string;
}

function itemEntries(item: LibraryItem): Sourced[] {
  const folder = FOLDERS[item.type];
  return item.files.map(({ path: file }) => {
    const suggested = suggestTarget(item, file);
    // Without its own target, it's only the file's name: it could be the project's README.
    const targetPath = suggested === file && folder !== undefined ? `${folder}/${file}` : suggested;
    return { entry: { itemId: item.id, file, targetPath }, source: item.id, name: item.name };
  });
}

/** Null if nothing was chosen. */
export function composeKit(
  kit: { slug: string; details: KitDetails } | null,
  items: readonly LibraryItem[],
): Composed | null {
  if (kit === null && items.length === 0) return null;
  const all: Sourced[] = (kit?.details.items ?? []).map((entry) => {
    return { entry, source: kit?.slug ?? "", name: kit?.details.name ?? "" };
  });
  for (const item of items) {
    for (const next of itemEntries(item)) {
      // The kit can have it already. Its path counts then.
      const known = all.some(
        ({ entry }) => entry.itemId === next.entry.itemId && entry.file === next.entry.file,
      );
      if (!known) all.push(next);
    }
  }
  const sources = new Map<string, string>();
  for (const { entry, source } of all) {
    const path = entry.targetPath.trim();
    if (!sources.has(path)) sources.set(path, source);
  }
  return {
    kit: {
      id: "new-project",
      name: [...(kit ? [kit.details.name] : []), ...items.map((item) => item.name)].join(", "),
      description: "",
      items: all.map(({ entry }) => entry),
    },
    kitOf: (path) => sources.get(path) ?? "",
    problem: problemOf(all, items),
  };
}

function problemOf(all: readonly Sourced[], items: readonly LibraryItem[]): string | null {
  const empty = items.find((item) => item.files.length === 0);
  if (empty) return `“${empty.name}” has no files.`;
  if (all.length === 0) return "The kit has no files.";
  if (all.length > MAX_KIT_FILES) {
    return `Together, they have more than ${String(MAX_KIT_FILES)} files.`;
  }
  const long = all.find(({ source }) => source.length > MAX_SOURCE);
  if (long) return `The folder name of “${long.name}” in the library is too long.`;

  // Windows and macOS usually ignore case. Problems in one kit are shown in its preview.
  const paths = all.map(({ entry }) => entry.targetPath.trim().toLowerCase());
  for (const [index, one] of all.entries()) {
    for (const [offset, two] of all.slice(index + 1).entries()) {
      const a = paths[index] ?? "";
      const b = paths[index + 1 + offset] ?? "";
      const clash = a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
      if (clash && one.source !== two.source) {
        return `“${one.name}” and “${two.name}” both use ${two.entry.targetPath.trim()}. Choose only one of them.`;
      }
    }
  }
  return null;
}
