import { create } from "zustand";

interface FilesState {
  /** Open folders by project id. Kept while the app runs, so other tabs don't close them. */
  openFolders: Readonly<Record<string, ReadonlySet<string>>>;
  showIgnored: boolean;
  setOpenFolders: (
    projectId: string,
    change: (current: ReadonlySet<string>) => ReadonlySet<string>,
  ) => void;
  setShowIgnored: (showIgnored: boolean) => void;
}

export const NO_FOLDERS: ReadonlySet<string> = new Set();

export const useFilesStore = create<FilesState>()((set) => ({
  openFolders: {},
  showIgnored: false,
  setOpenFolders: (projectId, change) => {
    set(({ openFolders }) => ({
      openFolders: {
        ...openFolders,
        [projectId]: change(openFolders[projectId] ?? NO_FOLDERS),
      },
    }));
  },
  setShowIgnored: (showIgnored) => {
    set({ showIgnored });
  },
}));
