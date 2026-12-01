/** What a selection creates, before anything is created (SPEC-phase-5.md §4). */

/** A set of choices that was tested, and what it creates. */
export interface StackSet {
  choices: readonly string[];
  /** In short, with `{name}` for the project's name. Only to show them. */
  commands: readonly (readonly string[])[];
  /** Before the basic files. Null if they depend on the installed tool. */
  files: readonly string[] | null;
  /** Files that DevLab changes after the tool. */
  changes: readonly string[];
  /** Files that DevLab creates for the choices. They're also in `files`. */
  adds: readonly string[];
  /** A template and its version, if DevLab only copies its files. Null if a tool runs. */
  copies: string | null;
}

const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id) => b.includes(id));

/** The set with exactly these choices, in any order, or null. */
export function findSet(sets: readonly StackSet[], selected: readonly string[]): StackSet | null {
  return sets.find(({ choices }) => sameIds(choices, selected)) ?? null;
}

export function previewCommands(set: StackSet, name: string): string[][] {
  return set.commands.map((command) =>
    command.map((part) => part.replaceAll("{name}", () => name)),
  );
}

export interface TreeRow {
  /** From the project's folder, with `/`. Unique. */
  path: string;
  name: string;
  /** How many folders it's in. */
  depth: number;
  kind: "folder" | "file";
  /** What DevLab does with it after the tool. Null for folders too. */
  by: "adds" | "changes" | null;
}

interface Folder {
  folders: Map<string, Folder>;
  files: Set<string>;
}

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
// Names that only differ in case keep the same order too.
const byName = (a: string, b: string) => collator.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);

/** Every file as rows of a tree: first folders, then files, each by name. */
export function previewTree(
  files: readonly string[],
  { adds, changes }: { adds: readonly string[]; changes: readonly string[] },
): TreeRow[] {
  const top: Folder = { folders: new Map(), files: new Set() };
  for (const path of [...files, ...adds]) {
    const parts = path.split("/");
    const file = parts.pop() ?? "";
    let folder = top;
    for (const part of parts) {
      const next: Folder = folder.folders.get(part) ?? { folders: new Map(), files: new Set() };
      folder.folders.set(part, next);
      folder = next;
    }
    folder.files.add(file);
  }

  const rows: TreeRow[] = [];
  const add = (folder: Folder, parent: string, depth: number) => {
    for (const name of [...folder.folders.keys()].sort(byName)) {
      const path = `${parent}${name}`;
      rows.push({ path, name, depth, kind: "folder", by: null });
      const inner = folder.folders.get(name);
      if (inner) add(inner, `${path}/`, depth + 1);
    }
    for (const name of [...folder.files].sort(byName)) {
      const path = `${parent}${name}`;
      const by = adds.includes(path) ? "adds" : changes.includes(path) ? "changes" : null;
      rows.push({ path, name, depth, kind: "file", by });
    }
  };
  add(top, "", 0);
  return rows;
}
