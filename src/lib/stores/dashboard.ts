import { create } from "zustand";

/** Where the user was on the dashboard when they opened a project's details. */
export interface DashboardPlace {
  scope: string;
  search: string;
  projectId: string;
}

interface DashboardState {
  /** Restored, then cleared, the next time the dashboard is shown. */
  returnTo: DashboardPlace | null;
  setReturnTo: (place: DashboardPlace | null) => void;
}

export const useDashboardStore = create<DashboardState>()((set) => ({
  returnTo: null,
  setReturnTo: (returnTo) => {
    set({ returnTo });
  },
}));
