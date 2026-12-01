import type { RepoChanges } from "./changes";

/** The first commit of a new project (SPEC-phase-4.md §6). Rust checks every write again. */

export const FIRST_SUBJECT = "Initial commit";

export interface FirstCommit {
  /** What the commit has, exactly. All of it is shown before. */
  paths: string[];
  /** The part that isn't staged yet. */
  toStage: string[];
  /** Why it can't be committed here, or null. */
  problem: string | null;
}

export function firstCommit(found: RepoChanges): FirstCommit {
  const { changes, total, hasCommits, operation, identity } = found;
  const paths = changes.map(({ path }) => path);
  const toStage = changes
    .filter(({ untracked, unstaged }) => untracked || unstaged !== null)
    .map(({ path }) => path);
  // A nested repository ends with "/", and git would only store a link to it.
  const nested = changes.find(({ path, submodule }) => submodule || path.endsWith("/"));
  return { paths, toStage, problem: problem() };

  function problem(): string | null {
    if (hasCommits) return "It already has a commit.";
    if (paths.length === 0) return "There is nothing to commit.";
    if (total > changes.length) {
      return "There are too many files to show them all. You can commit them in a terminal.";
    }
    if (operation !== null || changes.some(({ conflict }) => conflict)) {
      return "Something else is in progress in this repository.";
    }
    if (nested) return `${nested.path} is another repository. You can commit in a terminal.`;
    if (identity === null) return "Git doesn't know your name and email yet.";
    return null;
  }
}

/** Files that were staged by something else after the user saw `paths`. */
export function unexpectedStaged(now: RepoChanges, paths: readonly string[]): string[] {
  const shown = new Set(paths);
  return now.changes
    .filter(({ staged, path }) => staged !== null && !shown.has(path))
    .map(({ path }) => path);
}
