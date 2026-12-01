import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { parseDiff } from "@/core/git/diff";
import { readItem, type LibraryItem } from "@/core/library/item";
import type { ShownDiff } from "@/features/git";
import {
  chooseLibrary,
  createLibrary,
  forgetLibrary,
  getFileDiff,
  getFileHistory,
  getLibraryState,
  LIBRARY_PROJECT,
  listItems,
  openLibraryFile,
} from "@/lib/ipc/library";
import { queryKeys } from "@/lib/queryKeys";
import { NO_MESSAGE, useCommitStore } from "@/lib/stores/commit";
import { useGitSyncStore } from "@/lib/stores/gitSync";
import { toastError } from "@/lib/utils/toast";

/** Null if no library was chosen yet. */
export function useLibraryState() {
  return useQuery({ queryKey: queryKeys.library.state, queryFn: getLibraryState, staleTime: 0 });
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export function useItems(enabled = true) {
  return useQuery({
    enabled,
    queryKey: queryKeys.library.items,
    queryFn: async () => {
      const { items, incomplete } = await listItems();
      return {
        items: items
          .map(readItem)
          .filter((item): item is LibraryItem => item !== null)
          .sort((a, b) => collator.compare(a.name, b.name) || collator.compare(a.id, b.id)),
        incomplete,
      };
    },
    staleTime: 0,
  });
}

export function useLibraryFile(path: string | null) {
  return useQuery({
    queryKey: queryKeys.library.file(path),
    queryFn: () => {
      if (path === null) throw new Error("No file");
      return openLibraryFile(path);
    },
    enabled: path !== null,
    staleTime: 0,
  });
}

export function useFileHistory(path: string) {
  return useQuery({
    queryKey: queryKeys.library.history(path),
    queryFn: () => getFileHistory(path),
    staleTime: 0,
  });
}

export function useFileDiff(path: string, hash: string | null) {
  return useQuery({
    queryKey: queryKeys.library.diff(path, hash),
    queryFn: async (): Promise<ShownDiff> => {
      if (hash === null) throw new Error("No commit");
      const { text, truncated } = await getFileDiff(hash, path);
      return { kind: "text", diff: parseDiff(text, truncated) };
    },
    enabled: hash !== null,
  });
}

/** Reads everything about the library again. */
export function useRefreshLibrary(): () => Promise<void> {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.library.all });
}

const FOLDER_ACTIONS = {
  create: { run: createLibrary, failed: "Couldn't create the library" },
  choose: { run: chooseLibrary, failed: "Couldn't open the library" },
  forget: { run: forgetLibrary, failed: "Couldn't forget the library" },
} as const;

/**
 * Forgets what the Sync view knows. Git calls every library "library", so another one must
 * not start with the trust, branches, error or commit message of the last one.
 */
function forgetSync(queryClient: QueryClient) {
  queryClient.removeQueries({ queryKey: queryKeys.git.repo(LIBRARY_PROJECT) });
  queryClient.removeQueries({ queryKey: queryKeys.gitObjects.repo(LIBRARY_PROJECT) });
  queryClient.removeQueries({ queryKey: queryKeys.library.remote });
  useGitSyncStore.getState().setFailure(LIBRARY_PROJECT, undefined);
  useCommitStore.getState().setMessage(LIBRARY_PROJECT, NO_MESSAGE);
}

/** Creates, chooses or forgets the library. The first two open a native dialog. */
export function useFolderAction() {
  const queryClient = useQueryClient();
  const refresh = useRefreshLibrary();
  return useMutation({
    mutationFn: async (action: keyof typeof FOLDER_ACTIONS) => {
      // False if the native dialog was cancelled.
      if ((await FOLDER_ACTIONS[action].run()) !== false) forgetSync(queryClient);
    },
    onError: (error, action) => {
      toastError(FOLDER_ACTIONS[action].failed, error);
    },
    onSettled: refresh,
  });
}
