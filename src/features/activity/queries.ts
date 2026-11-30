import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import {
  DEFAULT_ACTIVITY_SETTINGS,
  validateThresholds,
  type ActivitySettings,
} from "@/core/activity/status";
import { getDb } from "@/db";
import { getSetting, setSetting, settingKeys } from "@/db/settings";
import { getGitVersion } from "@/lib/ipc/git";
import { queryKeys } from "@/lib/queryKeys";
import { toastError } from "@/lib/utils/toast";
import { fetchActivitySettings } from "./api";

/** The installed git version; `data` is null when git is missing. */
export function useGitVersion() {
  return useQuery({ queryKey: queryKeys.git.version, queryFn: getGitVersion });
}

export function useActivitySettings() {
  const queryClient = useQueryClient();
  const queryKey = queryKeys.settings.activity;
  const query = useQuery({ queryKey, queryFn: fetchActivitySettings });

  const save = useMutation({
    scope: { id: "activity-settings" }, // saves run in the order they were made
    mutationFn: async (changes: Partial<ActivitySettings>) => {
      const next = { ...(await fetchActivitySettings()), ...changes };
      const problem = validateThresholds(next.thresholds);
      if (problem) throw new Error(problem);
      await setSetting(await getDb(), settingKeys.activity, next);
    },
    onError: (error) => {
      toastError("Couldn't save the activity settings", error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });

  return {
    query,
    /** The defaults until the saved settings are loaded. */
    settings: query.data ?? DEFAULT_ACTIVITY_SETTINGS,
    save,
  };
}

export function useGitBannerDismissed() {
  const queryClient = useQueryClient();
  const queryKey = queryKeys.settings.gitBannerDismissed;
  const query = useQuery({
    queryKey,
    queryFn: async () =>
      getSetting(await getDb(), settingKeys.gitBannerDismissed, z.boolean(), false),
  });
  const dismiss = useMutation({
    mutationFn: async () => setSetting(await getDb(), settingKeys.gitBannerDismissed, true),
    onSuccess: () => {
      queryClient.setQueryData(queryKey, true);
    },
    onError: (error) => {
      toastError("Couldn't dismiss the message", error);
    },
  });
  return { query, dismiss };
}
