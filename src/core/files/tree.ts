import { relJoin } from "../paths";
import { providerFor } from "../providers/registry";
import type { StackInfo } from "../types";

/** The file tree of a project (SPEC-phase-2.md §2). Paths are relative, with `/`. */

export type FileKind = "folder" | "file" | "link";

export interface FileEntry {
  name: string;
  kind: FileKind;
  /** Ignored by git. */
  ignored: boolean;
}

export interface FolderListing {
  entries: FileEntry[];
  /** More than the number of entries if the folder has too many to list. */
  total: number;
}

/** What is known about an open folder. */
export type FolderState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "loaded"; listing: FolderListing };

export interface EntryRow {
  type: "entry";
  path: string;
  name: string;
  kind: FileKind;
  /** 1 = directly in the project. */
  level: number;
  /** Ignored by git, or a build folder, or inside one. */
  dimmed: boolean;
  /** Only folders can be open. */
  open: boolean;
  /** 1-based position among the entries shown in its folder, and how many there are. */
  position: number;
  siblings: number;
}

/** Says something about a folder, below it. */
export interface NoteRow {
  type: "note";
  /** The folder it belongs to. */
  path: string;
  level: number;
  note: "loading" | "error" | "empty" | "hidden" | "truncated";
  text: string;
}

export type TreeRow = EntryRow | NoteRow;

export interface TreeInput {
  /** By folder path; "" is the project. */
  folders: ReadonlyMap<string, FolderState>;
  open: ReadonlySet<string>;
  /** Build folders that the project's stacks use. */
  buildFolders: ReadonlySet<string>;
  /** Also shows ignored files and build folders, dimmed. */
  showIgnored: boolean;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

function compareEntries(a: FileEntry, b: FileEntry): number {
  if ((a.kind === "folder") !== (b.kind === "folder")) return a.kind === "folder" ? -1 : 1;
  return collator.compare(a.name, b.name) || (a.name < b.name ? -1 : 1);
}

/** Where the build folders of these stacks would be, whether or not they exist. */
export function buildFolderPaths(stacks: readonly StackInfo[]): Set<string> {
  return new Set(
    stacks.flatMap((stack) =>
      (providerFor(stack.stack)?.artifactDirs ?? []).map((dir) => relJoin(stack.root, dir)),
    ),
  );
}

/** The rows to show, from top to bottom. */
export function treeRows(input: TreeInput): TreeRow[] {
  const { folders, open, buildFolders, showIgnored } = input;
  const rows: TreeRow[] = [];

  const addFolder = (folder: string, level: number, parentDimmed: boolean) => {
    const addNote = (note: NoteRow["note"], text: string) => {
      rows.push({ type: "note", path: folder, level, note, text });
    };
    const state = folders.get(folder) ?? { status: "loading" };
    if (state.status === "loading") {
      addNote("loading", "Loading…");
      return;
    }
    if (state.status === "error") {
      addNote("error", state.message);
      return;
    }

    const { entries, total } = state.listing;
    const all = entries
      .map((entry) => {
        const path = relJoin(folder, entry.name);
        return { ...entry, path, dimmed: parentDimmed || entry.ignored || buildFolders.has(path) };
      })
      .sort(compareEntries);
    const shown = all.filter((entry) => showIgnored || !entry.dimmed);

    for (const [index, { path, name, kind, dimmed }] of shown.entries()) {
      const isOpen = kind === "folder" && open.has(path);
      rows.push({
        type: "entry",
        path,
        name,
        kind,
        level,
        dimmed,
        open: isOpen,
        position: index + 1,
        siblings: shown.length,
      });
      if (isOpen) addFolder(path, level + 1, dimmed);
    }

    if (all.length === 0) addNote("empty", "This folder is empty");
    else if (shown.length === 0) addNote("hidden", "Only ignored files");
    if (total > entries.length) {
      addNote(
        "truncated",
        `Only the first ${String(entries.length)} of ${String(total)} are shown`,
      );
    }
  };

  addFolder("", 1, false);
  return rows;
}

/** The folders above a path, from the top: "a/b/c.txt" → ["a", "a/b"]. */
export function parentFolders(path: string): string[] {
  const parts = path.split("/").slice(0, -1);
  return parts.map((_, index) => parts.slice(0, index + 1).join("/"));
}

/**
 * The next entry whose name starts with the typed text, or null. One letter moves on from
 * the current row; more letters can also stay on it. Starts over at the end.
 */
export function findByTyping(
  rows: readonly TreeRow[],
  current: number,
  typed: string,
): number | null {
  const wanted = typed.toLowerCase();
  if (wanted === "") return null;
  const first = typed.length === 1 ? current + 1 : current;
  for (let step = 0; step < rows.length; step += 1) {
    const index = (Math.max(first, 0) + step) % rows.length;
    const row = rows[index];
    if (row?.type === "entry" && row.name.toLowerCase().startsWith(wanted)) return index;
  }
  return null;
}
