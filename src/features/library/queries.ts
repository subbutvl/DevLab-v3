import { useQuery } from "@tanstack/react-query";
import { findContext } from "@/core/context/find";
import { scanFilters } from "@/core/scanning/pipeline";
import { usePreferences } from "@/features/preferences";
import { useProjects, whyUnavailable } from "@/features/projects";
import { findInProject } from "@/lib/ipc/context";
import { queryKeys } from "@/lib/queryKeys";

const STALE_MS = 5 * 60 * 1000;

/**
 * The AI context files of all projects that can be read. Only in memory. Changing the
 * projects or the ignore patterns reads them again.
 */
export function useContextFiles() {
  const projects = useProjects();
  const { query: preferences } = usePreferences();
  const patterns = preferences.data?.ignorePatterns;
  const readable = projects.data
    ?.filter((project) => whyUnavailable(project) === null)
    .map(({ id, name, path }) => ({ id, name, path }));

  const files = useQuery({
    queryKey: queryKeys.context.found(readable ?? [], patterns ?? []),
    queryFn: ({ signal }) => {
      const { skipDirs } = scanFilters(undefined, patterns);
      return findContext(
        readable ?? [],
        (path, contextPatterns) => findInProject(path, contextPatterns, skipDirs),
        () => signal.aborted,
      );
    },
    enabled: readable !== undefined && patterns !== undefined,
    staleTime: STALE_MS,
  });
  return {
    files,
    /** What has to be loaded first. */
    failed: [projects, preferences].find((query) => query.isError),
    projectCount: readable?.length ?? 0,
  };
}
