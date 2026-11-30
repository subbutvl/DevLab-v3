import type { ChangeGroup, ChangeItem, ChangeKind } from "@/core/git/changes";

export const GROUP_LABELS: Record<ChangeGroup, string> = {
  conflicts: "Conflicts",
  staged: "Staged",
  unstaged: "Changes",
  untracked: "New files",
};

/** A letter like in git, with a name for screen readers and the tooltip. */
export const KINDS: Record<ChangeKind, { letter: string; name: string; className: string }> = {
  added: { letter: "A", name: "added", className: "text-emerald-700 dark:text-emerald-400" },
  modified: { letter: "M", name: "modified", className: "text-amber-800 dark:text-amber-400" },
  deleted: { letter: "D", name: "deleted", className: "text-rose-700 dark:text-rose-400" },
  renamed: { letter: "R", name: "renamed", className: "text-sky-700 dark:text-sky-400" },
  copied: { letter: "C", name: "copied", className: "text-sky-700 dark:text-sky-400" },
  typeChanged: {
    letter: "T",
    name: "type changed",
    className: "text-amber-800 dark:text-amber-400",
  },
};

const CONFLICT = {
  letter: "!",
  name: "conflict",
  className: "text-rose-700 dark:text-rose-400",
};

export function kindOf(item: ChangeItem) {
  return item.kind === null ? CONFLICT : KINDS[item.kind];
}
