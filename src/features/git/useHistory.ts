import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { parseDiff } from "@/core/git/diff";
import { buildGraph } from "@/core/git/graph";
import { labelsByHash, type CommitFile } from "@/core/git/history";
import { getCommitDiff, getCommitInfo, getHistoryStart, getLogPage } from "@/lib/ipc/gitHistory";
import { queryKeys } from "@/lib/queryKeys";
import type { ShownDiff } from "./queries";

const NO_START: string[] = [];

/**
 * The commits loaded so far. Pages belong to fixed starting commits, so a refresh only
 * reads those and the labels again, however many pages are loaded.
 */
export function useHistory(projectPath: string, all: boolean) {
  const start = useQuery({
    queryKey: queryKeys.git.historyStart(projectPath, all),
    queryFn: () => getHistoryStart(projectPath, all),
    staleTime: 0,
  });
  const hashes = start.data?.start ?? NO_START;
  const pages = useInfiniteQuery({
    queryKey: queryKeys.gitObjects.log(projectPath, hashes),
    queryFn: ({ pageParam }) => getLogPage(projectPath, hashes, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, loaded) =>
      last.more ? loaded.reduce((sum, page) => sum + page.commits.length, 0) : undefined,
    enabled: start.data !== undefined,
    staleTime: Infinity,
  });

  const commits = useMemo(
    () => pages.data?.pages.flatMap((page) => page.commits) ?? null,
    [pages.data],
  );
  const graph = useMemo(() => buildGraph(commits ?? []), [commits]);
  const labels = useMemo(() => labelsByHash(start.data?.labels ?? []), [start.data]);
  return { start, pages, commits, graph, labels };
}

/** A commit never changes, so this is only read once. */
export function useCommit(projectPath: string, hash: string) {
  return useQuery({
    queryKey: queryKeys.gitObjects.commit(projectPath, hash),
    queryFn: () => getCommitInfo(projectPath, hash),
    staleTime: Infinity,
  });
}

export function useCommitDiff(projectPath: string, hash: string, file: CommitFile | null) {
  return useQuery({
    queryKey: queryKeys.gitObjects.diff(projectPath, hash, file?.path ?? null),
    queryFn: async (): Promise<ShownDiff> => {
      if (!file) throw new Error("No file");
      const { text, truncated } = await getCommitDiff(projectPath, hash, file.path, file.original);
      return { kind: "text", diff: parseDiff(text, truncated) };
    },
    enabled: file !== null,
    staleTime: Infinity,
  });
}
