/** Branches and remotes (SPEC-phase-2.md §5). Rust checks every action again. */

import type { GitOperation } from "./changes";

export interface Branch {
  /** The full name, such as `refs/remotes/origin/main`. */
  reference: string;
  /** `main`, also for a remote branch. */
  name: string;
  /** Null for a local branch. */
  remote: string | null;
  current: boolean;
  /** ISO date of its last commit. */
  date: string | null;
  subject: string;
}

export interface Upstream {
  remote: string;
  branch: string;
  gone: boolean;
  ahead: number;
  behind: number;
}

export interface PushTarget {
  remote: string;
  branch: string;
  urls: string[];
  /** Ask first: the branch isn't on the remote yet, or isn't followed. */
  first: boolean;
}

/** Each problem says why DevLab doesn't do something here, or is null. */
export interface RepoRefs {
  /** Null when HEAD is detached. */
  current: string | null;
  hasCommits: boolean;
  operation: GitOperation | null;
  upstream: Upstream | null;
  fetchFrom: string | null;
  fetchProblem: string | null;
  pullProblem: string | null;
  pushTo: PushTarget | null;
  pushProblem: string | null;
  /** The newest first. */
  branches: Branch[];
  /** More than the number of branches if there are too many to list. */
  total: number;
}

export interface SyncState {
  /** How the branch compares with the remote one, as of the last fetch. */
  summary: string;
  /** Why each button is disabled, or null. */
  fetch: string | null;
  pull: string | null;
  push: string | null;
  /** Needs an editor or a terminal, or null. */
  handOff: string | null;
}

export function syncState(refs: RepoRefs): SyncState {
  const { upstream } = refs;
  const followed = upstream && upstream.remote !== "." ? upstream : null;
  const diverged = followed !== null && followed.ahead > 0 && followed.behind > 0;
  const name = followed ? `${followed.remote}/${followed.branch}` : "";

  let summary: string;
  if (!refs.current) summary = "Not on a branch";
  else if (!followed) summary = upstream ? "Follows a local branch" : "Only on this computer";
  else if (followed.gone) summary = `${name} doesn't exist any more`;
  else {
    const parts = [
      followed.ahead > 0 ? `${String(followed.ahead)} to push` : "",
      followed.behind > 0 ? `${String(followed.behind)} to pull` : "",
    ].filter((part) => part !== "");
    summary = parts.length > 0 ? `${parts.join(", ")} (${name})` : `Up to date with ${name}`;
  }

  const split = diverged ? "Both sides have new commits" : null;
  const isLevel = refs.pushTo !== null && !refs.pushTo.first && followed?.ahead === 0;
  const pullGone = followed?.gone ? "The remote branch doesn't exist any more" : null;
  return {
    summary,
    fetch: refs.fetchProblem,
    pull: refs.pullProblem ?? pullGone ?? split,
    push: refs.pushProblem ?? split ?? (isLevel ? "There is nothing to push" : null),
    handOff: diverged
      ? "This branch and the remote one both have new commits. Merge or rebase them in an editor or terminal."
      : ([
          // Only what comes from unusual settings. The rest is normal, such as no remote.
          refs.fetchFrom !== null ? refs.fetchProblem : null,
          followed !== null ? refs.pushProblem : null,
        ]
          .filter((problem) => problem !== null)
          .map((problem) => `${problem}. Use an editor or terminal for this.`)[0] ?? null),
  };
}

/** Enough to choose from. Typing more of the name finds the others. */
export const MAX_BRANCH_RESULTS = 100;

export interface BranchResults {
  branches: Branch[];
  /** Including those that aren't shown. */
  matches: number;
  /** The name for a new branch, if what was typed isn't a local branch. */
  create: string | null;
}

/**
 * Local branches first. A remote branch is left out if there is a local one with its name:
 * that's the one to switch to.
 */
export function searchBranches(refs: RepoRefs, query: string): BranchResults {
  const typed = query.trim();
  const wanted = typed.toLowerCase();
  const local = refs.branches.filter((branch) => branch.remote === null);
  // As in Rust: on Windows and macOS, `Main` and `main` can be the same file.
  const names = new Set(local.map((branch) => branch.name.toLowerCase()));
  const remote = refs.branches.filter(
    (branch) => branch.remote !== null && !names.has(branch.name.toLowerCase()),
  );
  const matches = [...local, ...remote].filter((branch) =>
    branchLabel(branch).toLowerCase().includes(wanted),
  );
  return {
    branches: matches.slice(0, MAX_BRANCH_RESULTS),
    matches: matches.length,
    create: typed !== "" && !names.has(wanted) ? typed : null,
  };
}

export function branchLabel({ remote, name }: Branch): string {
  return remote === null ? name : `${remote}/${name}`;
}
