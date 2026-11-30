import { create } from "zustand";

/** A file with unsaved changes. */
export interface Draft {
  projectId: string;
  projectPath: string;
  /** Relative to the project. */
  file: string;
  text: string;
  /** What was opened or last saved. Always different from `text`. */
  baseText: string;
  /** The version of `baseText` on disk. */
  version: string;
}

interface DraftState {
  /** At most one: opening another file asks what to do with it first. */
  draft: Draft | null;
  setDraft: (draft: Draft | null) => void;
}

/**
 * Kept here, not in the editor: a refresh or a folder that goes missing can close the
 * editor, and the text must survive that. Only in memory, because it can be an `.env` file.
 */
export const useDraftStore = create<DraftState>()((set) => ({
  draft: null,
  setDraft: (draft) => {
    set({ draft });
  },
}));

/** The draft, if it belongs to this file. */
export function useDraftOf(projectId: string, file: string | null): Draft | null {
  return useDraftStore(({ draft }) =>
    draft?.projectId === projectId && draft.file === file ? draft : null,
  );
}
