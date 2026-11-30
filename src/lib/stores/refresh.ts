import { create } from "zustand";

interface RefreshState {
  /** The git and activity refresh that is running, shown in the sidebar. */
  progress: { done: number; total: number } | null;
  /** Goes up by one for each request; BackgroundRefresh listens. */
  requests: number;
  setProgress: (progress: { done: number; total: number } | null) => void;
  /** Refreshes every project now, e.g. after a rescan. */
  requestRefresh: () => void;
}

export const useRefreshStore = create<RefreshState>()((set) => ({
  progress: null,
  requests: 0,
  setProgress: (progress) => {
    set({ progress });
  },
  requestRefresh: () => {
    set((state) => ({ requests: state.requests + 1 }));
  },
}));
