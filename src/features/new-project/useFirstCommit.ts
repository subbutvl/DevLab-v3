import { useMutation, useQueryClient } from "@tanstack/react-query";
import { unexpectedStaged, type FirstCommit } from "@/core/git/firstCommit";
import { ensureTrust, writeKey } from "@/features/git";
import { commitStaged, getChanges, stagePaths } from "@/lib/ipc/gitChanges";
import { queryKeys } from "@/lib/queryKeys";
import { useRefreshStore } from "@/lib/stores/refresh";

export interface FirstCommitRequest {
  /** What the user saw and confirmed. */
  shown: FirstCommit;
  subject: string;
  /** The secret check. If it returns false or fails, nothing is committed. */
  check: (subject: string, body: string) => Promise<boolean>;
}

export type FirstCommitResult =
  | { kind: "committed"; hash: string }
  /** Nothing changed. */
  | { kind: "notTrusted" }
  /** The files are staged, but nothing was committed. */
  | { kind: "declined" };

/** Asks for trust in a native dialog first. Before that, nothing is staged. */
export function useFirstCommit(project: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: writeKey(project),
    mutationFn: async (request: FirstCommitRequest): Promise<FirstCommitResult> => {
      const { shown, subject, check } = request;
      if (shown.problem !== null) throw new Error(shown.problem);
      if (!(await ensureTrust(queryClient, project))) return { kind: "notTrusted" };
      // Exactly these files, not everything that is there by now.
      if (shown.toStage.length > 0) await stagePaths(project, shown.toStage);
      if (!(await check(subject, ""))) return { kind: "declined" };
      const [other] = unexpectedStaged(await getChanges(project), shown.paths);
      if (other !== undefined) {
        throw new Error(`Another program staged ${other}, so nothing was committed.`);
      }
      return { kind: "committed", hash: await commitStaged(project, subject, "") };
    },
    onSettled: async () => {
      useRefreshStore.getState().requestRefresh(); // its branch and activity
      await queryClient.invalidateQueries({ queryKey: queryKeys.git.repo(project) });
    },
  });
}
