import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getDb } from "@/db";
import {
  createStackPreset,
  deleteStackPreset,
  listStackPresets,
  type StackPresetInput,
} from "@/db/stackPresets";
import { queryKeys } from "@/lib/queryKeys";
import { toastError } from "@/lib/utils/toast";

/** The user's own presets, by name. */
export function useStackPresets() {
  return useQuery({
    queryKey: queryKeys.stackPresets,
    queryFn: async () => listStackPresets(await getDb()),
  });
}

/** Saving shows its problem in the dialog, such as a name that is taken. */
export function useSaveStackPreset() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: StackPresetInput) =>
      createStackPreset(await getDb(), input, new Date().toISOString()),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.stackPresets }),
  });
}

export function useDeleteStackPreset() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => deleteStackPreset(await getDb(), id),
    onError: (error) => {
      toastError("Couldn't delete the preset", error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.stackPresets }),
  });
}
