import { useQueries, useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { parentFolders, type FolderListing, type FolderState } from "@/core/files/tree";
import { listFolder, openFile } from "@/lib/ipc/files";
import { queryKeys } from "@/lib/queryKeys";

/** Previews can be 10 MB, so closed ones don't stay in memory for long. */
const PREVIEW_KEPT_MS = 30_000;

/** Always the same function, so its result only changes when a folder does. */
function toStates(results: UseQueryResult<FolderListing>[]): FolderState[] {
  return results.map((result) => {
    if (result.data) return { status: "loaded", listing: result.data };
    if (result.error) return { status: "error", message: result.error.message };
    return { status: "loading" };
  });
}

/** The contents of the project folder and of every open folder that can be seen. */
export function useFolders(
  projectPath: string,
  open: ReadonlySet<string>,
): ReadonlyMap<string, FolderState> {
  const folders = useMemo(
    () => ["", ...[...open].filter((path) => parentFolders(path).every((up) => open.has(up)))],
    [open],
  );
  const states = useQueries({
    queries: folders.map((folder) => ({
      queryKey: queryKeys.files.folder(projectPath, folder),
      queryFn: () => listFolder(projectPath, folder),
    })),
    combine: toStates,
  });
  return useMemo(
    () => new Map(folders.map((folder, index) => [folder, states[index] ?? { status: "loading" }])),
    [folders, states],
  );
}

/** One file, for its preview. It's read again each time it's opened. */
export function useOpenedFile(projectPath: string, file: string) {
  return useQuery({
    queryKey: queryKeys.files.file(projectPath, file),
    queryFn: () => openFile(projectPath, file),
    staleTime: 0,
    gcTime: PREVIEW_KEPT_MS,
  });
}

/** Reads the tree and the open file again. */
export function useRefreshFiles(projectPath: string): () => void {
  const queryClient = useQueryClient();
  return useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.files.project(projectPath) });
  }, [queryClient, projectPath]);
}
