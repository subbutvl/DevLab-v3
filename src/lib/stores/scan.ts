import { create } from "zustand";

/** The scan that is running, shown in the sidebar. */
export interface ScanActivity {
  /** Also the id for `cancelScan`. */
  scanId: string;
  phase: "scanning" | "detecting" | "activity";
  /** 1-based position and total: folders while scanning, otherwise projects. */
  current: number;
  total: number;
}

interface ScanState {
  activity: ScanActivity | null;
  /** Goes up by one for each "Rescan" request; RescanController listens. */
  rescanRequests: number;
  report: (activity: ScanActivity) => void;
  /** Clears the activity if it still belongs to this scan. */
  finish: (scanId: string) => void;
  requestRescan: () => void;
}

export const useScanStore = create<ScanState>()((set) => ({
  activity: null,
  rescanRequests: 0,
  report: (activity) => {
    set({ activity });
  },
  finish: (scanId) => {
    set((state) => (state.activity?.scanId === scanId ? { activity: null } : state));
  },
  requestRescan: () => {
    set((state) => ({ rescanRequests: state.rescanRequests + 1 }));
  },
}));
