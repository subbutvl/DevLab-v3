import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { DEFAULT_PREFERENCES, type Preferences } from "@/core/preferences";
import { getDb } from "@/db";
import { loadPreferences, savePreferences } from "@/db/settings";
import { queryKeys } from "@/lib/queryKeys";
import { formatDate, formatRelativeTime } from "@/lib/utils/format";
import { toastError } from "@/lib/utils/toast";

export function usePreferences() {
  const queryClient = useQueryClient();
  const queryKey = queryKeys.settings.preferences;
  const query = useQuery({
    queryKey,
    queryFn: async () => loadPreferences(await getDb()),
  });

  const save = useMutation({
    scope: { id: "preferences" }, // saves run in the order they were made
    mutationFn: async (changes: Partial<Preferences>) => savePreferences(await getDb(), changes),
    onMutate: async (changes) => {
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<Preferences>(queryKey, (current) =>
        current ? { ...current, ...changes } : current,
      );
    },
    onError: (error) => {
      toastError("Couldn't save the setting", error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });

  return {
    query,
    /** The defaults until the saved preferences are loaded. */
    preferences: query.data ?? DEFAULT_PREFERENCES,
    save,
  };
}

/** Formats dates the way the user chose in Settings → General. */
export function useDates(): (iso: string | null) => string {
  const { dateFormat } = usePreferences().preferences;
  return useCallback(
    (iso) => (dateFormat === "absolute" ? formatDate(iso) : formatRelativeTime(iso)),
    [dateFormat],
  );
}
