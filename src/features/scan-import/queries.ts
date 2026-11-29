import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import { addScanRoot, fetchImportTargets, fetchScanRoots, removeScanRoot } from "./api";

export function useScanRoots() {
  return useQuery({ queryKey: queryKeys.scanRoots.list, queryFn: fetchScanRoots });
}

export function useImportTargets() {
  return useQuery({ queryKey: queryKeys.workspaces.list, queryFn: fetchImportTargets });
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
