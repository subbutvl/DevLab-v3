import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import { toastError } from "@/lib/utils/toast";
import { addScanRoot, changeScanRootDepth, fetchScanRoots, removeScanRoot } from "./api";

export function useScanRoots() {
  return useQuery({ queryKey: queryKeys.scanRoots.list, queryFn: fetchScanRoots });
}

export function useAddScanRoot() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: addScanRoot,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.scanRoots.list }),
  });
}

export function useRemoveScanRoot() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, removeProjects }: { id: string; removeProjects: boolean }) =>
      removeScanRoot(id, removeProjects),
    onSettled: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.scanRoots.list }),
        queryClient.invalidateQueries({ queryKey: queryKeys.projects.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.workspaces.list }),
      ]);
    },
  });
}

export function useChangeScanRootDepth() {
  const queryClient = useQueryClient();
  return useMutation({
    scope: { id: "scan-root-depth" }, // saves run in the order they were made
    mutationFn: ({ id, maxDepth }: { id: string; maxDepth: number }) =>
      changeScanRootDepth(id, maxDepth),
    onError: (error) => {
      toastError("Couldn't change the depth", error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.scanRoots.list }),
  });
}
