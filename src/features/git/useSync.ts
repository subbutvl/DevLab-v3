import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AppError } from "@/lib/ipc/errors";
import {
  cancelGit,
  createBranch,
  fetchRemote,
  getRefs,
  onGitProgress,
  pullBranch,
  pushBranch,
  switchBranch,
} from "@/lib/ipc/gitSync";
import { queryKeys } from "@/lib/queryKeys";
import { useGitSyncStore } from "@/lib/stores/gitSync";
import { toastError } from "@/lib/utils/toast";
import { ensureTrust, useRefreshChanges, writeKey } from "./queries";

export function useRefs(projectPath: string) {
  return useQuery({
    queryKey: queryKeys.git.refs(projectPath),
    queryFn: () => getRefs(projectPath),
    staleTime: 0,
  });
}

export type SyncAction =
  | { type: "fetch" }
  | { type: "pull"; branch: string }
  | { type: "push"; branch: string; first: boolean }
  | { type: "switch"; reference: string; name: string; confirmed: boolean }
  | { type: "create"; name: string };

const LABELS: Record<SyncAction["type"], { running: string; failed: string }> = {
  fetch: { running: "Fetching…", failed: "Couldn't fetch" },
  pull: { running: "Pulling…", failed: "Couldn't pull" },
  push: { running: "Pushing…", failed: "Couldn't push" },
  switch: { running: "Switching…", failed: "Couldn't switch" },
  create: { running: "Creating the branch…", failed: "Couldn't create the branch" },
};

/** Returns what to say when it worked. */
async function perform(project: string, action: SyncAction): Promise<string> {
  switch (action.type) {
    case "fetch":
      await fetchRemote(project);
      return "Fetched";
    case "pull": {
      const result = await pullBranch(project, action.branch);
      return result === "updated" ? `Updated ${action.branch}` : "Already up to date";
    }
    case "push":
      await pushBranch(project, action.branch, action.first);
      return `Pushed ${action.branch}`;
    case "switch":
      await switchBranch(project, action.reference, action.confirmed);
      return `Switched to ${action.name}`;
    case "create":
      await createBranch(project, action.name);
      return `Created ${action.name}`;
  }
}

/**
 * Runs one action at a time, also together with staging and committing. Its progress and
 * failure are in a store, so they are still there after leaving the Git tab.
 */
export function useSync(projectPath: string, onChanged: () => void) {
  const queryClient = useQueryClient();
  const refresh = useRefreshChanges(projectPath);
  const { setRun, updateRun, setFailure } = useGitSyncStore.getState();
  const run = useGitSyncStore((state) => state.runs[projectPath]);
  const failure = useGitSyncStore((state) => state.failures[projectPath]);

  const mutation = useMutation({
    mutationKey: writeKey(projectPath),
    mutationFn: async (action: SyncAction): Promise<string | null> => {
      setFailure(projectPath, undefined);
      if (!(await ensureTrust(queryClient, projectPath))) return null;
      setRun(projectPath, {
        label: LABELS[action.type].running,
        canCancel: ["fetch", "pull", "push"].includes(action.type),
        cancelling: false,
        step: null,
        percent: null,
      });
      const stop = await onGitProgress(({ project, step, percent }) => {
        if (project === projectPath) updateRun(project, { step, percent });
      });
      try {
        return await perform(projectPath, action);
      } finally {
        stop();
      }
    },
    onSuccess: (message) => {
      if (message !== null) toast.success(message);
    },
    onError: (error, action) => {
      const cancelled = error instanceof AppError && error.code === "CANCELLED";
      // After a cancelled push, the commits may be on the remote. That must not be missed.
      if (cancelled && action.type !== "push") toast("Cancelled");
      else setFailure(projectPath, { title: LABELS[action.type].failed, error });
    },
    onSettled: async () => {
      setRun(projectPath, undefined);
      onChanged();
      await Promise.all([
        refresh(),
        queryClient.invalidateQueries({ queryKey: queryKeys.git.trusted }),
        // Pulling and switching change the files.
        queryClient.invalidateQueries({ queryKey: queryKeys.files.project(projectPath) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.readme(projectPath) }),
      ]);
    },
  });

  return {
    start: mutation.mutate,
    run,
    failure,
    closeFailure: () => {
      setFailure(projectPath, undefined);
    },
    cancel: () => {
      updateRun(projectPath, { cancelling: true });
      cancelGit(projectPath).catch((error: unknown) => {
        updateRun(projectPath, { cancelling: false });
        toastError("Couldn't cancel", error);
      });
    },
  };
}
