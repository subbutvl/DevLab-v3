import { create } from "zustand";

interface PaletteState {
  open: boolean;
  /** Does nothing while a dialog or menu is open, because it would cover it. */
  show: () => void;
  hide: () => void;
}

export const usePaletteStore = create<PaletteState>()((set) => ({
  open: false,
  show: () => {
    if (document.querySelector("[role=dialog], [role=alertdialog], [role=menu], [role=listbox]")) {
      return;
    }
    set({ open: true });
  },
  hide: () => {
    set({ open: false });
  },
}));
