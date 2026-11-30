/** The Git tab's list of changes (SPEC-phase-2.md §4). Rust checks every action again. */

export type ChangeKind = "added" | "modified" | "deleted" | "renamed" | "copied" | "typeChanged";

export type GitOperation = "merge" | "rebase" | "cherryPick" | "revert";

/** One changed path. It can be changed in the index and, again, in the working folder. */
export interface Change {
  /** Relative to the repository. A nested repository ends with `/`. */
  path: string;
  /** The path before a rename or copy. */
  original: string | null;
  staged: ChangeKind | null;
  unstaged: ChangeKind | null;
  untracked: boolean;
  conflict: boolean;
  submodule: boolean;
}

export interface RepoChanges {
  changes: Change[];
  /** More than the number of changes if there are too many to list. */
  total: number;
  /** Null when HEAD is detached. */
  branch: string | null;
  hasCommits: boolean;
  /** What has to be finished first, outside DevLab. */
  operation: GitOperation | null;
  /** "Name <email>", or null if it isn't set up. */
  identity: string | null;
  /** DevLab may change this repository. */
  trusted: boolean;
}

export type ChangeGroup = "conflicts" | "staged" | "unstaged" | "untracked";

export interface ChangeItem {
  /** Unique, because a path can be both staged and changed again. */
  key: string;
  group: ChangeGroup;
  path: string;
  original: string | null;
  /** Null for conflicts. */
  kind: ChangeKind | null;
  /** Why DevLab can't stage or unstage it, or null. */
  blocked: string | null;
}

export const GROUP_ORDER: readonly ChangeGroup[] = ["conflicts", "staged", "unstaged", "untracked"];

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Each group in path order. Groups without changes are left out. */
export function groupChanges(
  changes: readonly Change[],
): { group: ChangeGroup; items: ChangeItem[] }[] {
  const groups = new Map<ChangeGroup, ChangeItem[]>(GROUP_ORDER.map((group) => [group, []]));
  const add = (
    group: ChangeGroup,
    change: Change,
    kind: ChangeKind | null,
    blocked: string | null = null,
  ) => {
    const { path } = change;
    // Both sides of a change can't be a rename, so the original belongs to the one that is.
    const original = kind === "renamed" || kind === "copied" ? change.original : null;
    groups.get(group)?.push({ key: `${group}:${path}`, group, path, original, kind, blocked });
  };

  for (const change of changes) {
    if (change.conflict) {
      add("conflicts", change, null, "Resolve the conflict in an editor or terminal first");
    } else if (change.untracked) {
      const nested = change.path.endsWith("/");
      add(
        "untracked",
        change,
        "added",
        nested ? "This folder is a git repository of its own" : null,
      );
    } else {
      if (change.staged) add("staged", change, change.staged);
      if (change.unstaged) add("unstaged", change, change.unstaged);
    }
  }
  return GROUP_ORDER.map((group) => ({
    group,
    items: (groups.get(group) ?? []).sort((a, b) => collator.compare(a.path, b.path)),
  })).filter(({ items }) => items.length > 0);
}

/**
 * The paths to stage or unstage for these items. A rename is two changes: a new file and a
 * deleted one. A copy is only one, because its original didn't change.
 */
export function pathsOf(items: readonly ChangeItem[]): string[] {
  const paths = items
    .filter((item) => item.blocked === null)
    .flatMap((item) =>
      item.kind === "renamed" && item.original !== null ? [item.path, item.original] : [item.path],
    );
  return [...new Set(paths)];
}

/** Finds an item again after it moved to another group, for example when it was staged. */
export function findItem(
  items: readonly ChangeItem[],
  wanted: { key: string; path: string } | null,
): ChangeItem | null {
  if (wanted === null) return null;
  return (
    items.find((item) => item.key === wanted.key) ??
    items.find((item) => item.path === wanted.path) ??
    null
  );
}

/**
 * Where the focus goes when an item left its group: to the next item there, or else to the
 * previous one. So staging several files in a row works. The last one is followed.
 */
export function itemAfterMove(
  before: readonly ChangeItem[],
  after: readonly ChangeItem[],
  key: string,
): ChangeItem | null {
  const index = before.findIndex((item) => item.key === key);
  const moved = before[index];
  if (!moved) return null;
  const neighbors = [...before.slice(index + 1), ...before.slice(0, index).reverse()];
  for (const neighbor of neighbors) {
    if (neighbor.group !== moved.group) continue;
    const found = after.find((item) => item.key === neighbor.key);
    if (found) return found;
  }
  return findItem(after, moved);
}

export const OPERATION_LABELS: Record<GitOperation, string> = {
  merge: "merge",
  rebase: "rebase",
  cherryPick: "cherry-pick",
  revert: "revert",
};

/** Why a commit isn't possible, or null. The same rules as in src-tauri/src/git/write.rs. */
export function commitProblem(info: RepoChanges): string | null {
  if (info.operation !== null) {
    return `A ${OPERATION_LABELS[info.operation]} is in progress. Finish it first.`;
  }
  if (info.changes.some((change) => change.conflict)) {
    return "There are conflicts. Resolve them first.";
  }
  if (!info.changes.some((change) => change.staged !== null)) return "Nothing is staged.";
  if (info.identity === null) return "Git doesn't know your name and email yet.";
  return null;
}
