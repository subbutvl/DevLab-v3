import { create } from "zustand";

/** A fetch, pull, push or branch action, so that leaving the Git tab doesn't hide it. */
export interface SyncRun {
  /** "Pushing…" */
  label: string;
  canCancel: boolean;
  cancelling: boolean;
  step: string | null;
  percent: number | null;
}

export interface SyncFailure {
  title: string;
  error: Error;
}

interface GitSyncState {
  /** Both are by project path, and only in memory. */
  runs: Readonly<Record<string, SyncRun | undefined>>;
  failures: Readonly<Record<string, SyncFailure | undefined>>;
  setRun: (project: string, run: SyncRun | undefined) => void;
  /** Does nothing if it has finished. */
  updateRun: (project: string, change: Partial<SyncRun>) => void;
  setFailure: (project: string, failure: SyncFailure | undefined) => void;
}

export const useGitSyncStore = create<GitSyncState>()((set) => ({
  runs: {},
  failures: {},
  setRun: (project, run) => {
    set(({ runs }) => ({ runs: { ...runs, [project]: run } }));
  },
  updateRun: (project, change) => {
    set(({ runs }) => {
      const run = runs[project];
      return run ? { runs: { ...runs, [project]: { ...run, ...change } } } : {};
    });
  },
  setFailure: (project, failure) => {
    set(({ failures }) => ({ failures: { ...failures, [project]: failure } }));
  },
}));
