import {
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
import type { ChangeItem, RepoChanges } from "@/core/git/changes";
import { newFileDiff, parseDiff, type ParsedDiff } from "@/core/git/diff";
import { AppError } from "@/lib/ipc/errors";
import { openFile } from "@/lib/ipc/files";
import {
  askForTrust,
  commitStaged,
  getChanges,
  getDiff,
  stagePaths,
  unstagePaths,
} from "@/lib/ipc/gitChanges";
import { onWindowFocus } from "@/lib/ipc/window";
import { queryKeys } from "@/lib/queryKeys";
import { toastError } from "@/lib/utils/toast";

export function useChanges(projectPath: string) {
  return useQuery({
    queryKey: queryKeys.git.changes(projectPath),
    queryFn: () => getChanges(projectPath),
    staleTime: 0,
  });
}

/** Reads the changes and the open diff again. */
export function useRefreshChanges(projectPath: string): () => Promise<void> {
  const queryClient = useQueryClient();
  return useCallback(
    () => queryClient.invalidateQueries({ queryKey: queryKeys.git.repo(projectPath) }),
    [queryClient, projectPath],
  );
}

/** People change files and use git elsewhere, then come back. */
export function useRefreshOnFocus(refresh: () => Promise<void>): void {
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    onWindowFocus(() => void refresh()).then(
      (stop) => {
        if (disposed) stop();
        else unlisten = stop;
      },
      (error: unknown) => {
        toastError("The changes don't refresh by themselves", error);
      },
    );
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [refresh]);
}

export type ShownDiff =
  | { kind: "text"; diff: ParsedDiff }
  /** There is nothing to compare, and why. */
  | { kind: "message"; text: string };

async function readDiff(projectPath: string, item: ChangeItem): Promise<ShownDiff> {
  if (item.group !== "untracked") {
    const { text, truncated } = await getDiff(
      projectPath,
      item.path,
      item.original,
      item.group === "staged",
    );
    return { kind: "text", diff: parseDiff(text, truncated) };
  }
  // Git has no diff for files it doesn't track.
  const { content } = await openFile(projectPath, item.path);
  if (content.kind === "text") return { kind: "text", diff: newFileDiff(content.text) };
  const text =
    content.kind === "tooLarge"
      ? "This new file is too large to show."
      : "This new file isn't text, so it can't be shown here.";
  return { kind: "message", text };
}

export function useDiff(projectPath: string, item: ChangeItem) {
  return useQuery({
    queryKey: queryKeys.git.diff(projectPath, item.key, item.original),
    queryFn: () => readDiff(projectPath, item),
    enabled: item.blocked === null,
    staleTime: 0,
  });
}

/** Shared by everything that changes a repository: only one runs at a time. */
export const writeKey = (projectPath: string) => ["git", "write", projectPath];

export function useBusy(projectPath: string): boolean {
  return useIsMutating({ mutationKey: writeKey(projectPath) }) > 0;
}

/** Asks in a native dialog if DevLab doesn't know that the repository is trusted. */
export async function ensureTrust(queryClient: QueryClient, projectPath: string) {
  const known = queryClient.getQueryData<RepoChanges>(queryKeys.git.changes(projectPath));
  return known?.trusted === true || (await askForTrust(projectPath));
}

/**
 * Runs right before a commit, while nothing else can change the repository from here. If
 * it returns false or fails, nothing is committed.
 */
export type CommitCheckFn = (subject: string, body: string) => Promise<boolean>;

export type GitAction =
  | { type: "stage" | "unstage"; paths: string[] }
  | { type: "commit"; subject: string; body: string; check: CommitCheckFn | undefined };

/** `done` is false if the user didn't agree to it. Only commits have a hash. */
export type GitActionResult = { done: true; hash: string | null } | { done: false };

/**
 * Changes the repository. Asks for trust first, if needed, in a native dialog. One action
 * at a time: `busy` is true for every user of this hook with the same project.
 */
export function useGitAction(projectPath: string) {
  const queryClient = useQueryClient();
  const refresh = useRefreshChanges(projectPath);

  const mutation = useMutation({
    mutationKey: writeKey(projectPath),
    mutationFn: async (action: GitAction): Promise<GitActionResult> => {
      if (!(await ensureTrust(queryClient, projectPath))) return { done: false };
      switch (action.type) {
        case "stage":
          await stagePaths(projectPath, action.paths);
          return { done: true, hash: null };
        case "unstage":
          await unstagePaths(projectPath, action.paths);
          return { done: true, hash: null };
        case "commit":
          if (action.check && !(await action.check(action.subject, action.body))) {
            return { done: false };
          }
          return { done: true, hash: await commitStaged(projectPath, action.subject, action.body) };
      }
    },
    onError: (error, action) => {
      // The commit form shows its own errors, with the output of hooks.
      if (action.type !== "commit") toastError(`Couldn't ${action.type} the changes`, error);
      // Trust was removed in the meantime. The refresh makes the next try ask again.
      else if (error instanceof AppError && error.code === "NOT_TRUSTED") {
        toastError("Trust this repository first", error);
      }
    },
    onSettled: () =>
      Promise.all([refresh(), queryClient.invalidateQueries({ queryKey: queryKeys.git.trusted })]),
  });

  return { mutation, busy: useBusy(projectPath) };
}
