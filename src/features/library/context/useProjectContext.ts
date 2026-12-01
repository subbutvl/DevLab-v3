import { useQuery, useQueryClient } from "@tanstack/react-query";
import { readManifest } from "@/core/kits/apply";
import { checkDrift, detachFile, readTracked, type DriftFile } from "@/core/kits/drift";
import type { TrackedFile } from "@/core/kits/manifest";
import { findContext, type ContextFile } from "@/core/context/find";
import { scanFilters } from "@/core/scanning/pipeline";
import type { Project } from "@/core/types";
import { usePreferences } from "@/features/preferences";
import { useProjects } from "@/features/projects";
import { findInProject } from "@/lib/ipc/context";
import { getLibraryRemote, getLibraryState } from "@/lib/ipc/library";
import { queryKeys } from "@/lib/queryKeys";
import { kitIO, placeholderValues } from "../kits/useKits";

export interface ProjectDrift {
  files: DriftFile[];
  /** Why `.devlab/kit.json` can't be used, or null. */
  problem: string | null;
}

/** The project's tracked files, compared with the library. */
export function useDrift(project: Project) {
  return useQuery({
    queryKey: queryKeys.context.drift(project.id),
    queryFn: async ({ signal }): Promise<ProjectDrift> => {
      const io = kitIO(project.path);
      const state = await readManifest(io.readTarget);
      if (state.kind === "problem") return { files: [], problem: state.message };
      if (state.kind === "none") return { files: [], problem: null };
      const library = await getLibraryState();
      const current =
        library && !library.problem
          ? { name: library.name, remote: (await getLibraryRemote()).url }
          : null;
      const values = placeholderValues(project);
      const files = await checkDrift(state.manifest, current, values, io, () => signal.aborted);
      return { files, problem: null };
    },
    staleTime: 0,
  });
}

/** Both versions of one tracked file. Null reads nothing. */
export function useTrackedTexts(project: Project, file: TrackedFile | null) {
  return useQuery({
    queryKey: queryKeys.context.tracked(project.id, file),
    queryFn: () => {
      if (file === null) throw new Error("No file");
      return readTracked(file, placeholderValues(project), kitIO(project.path));
    },
    enabled: file !== null,
    staleTime: 0,
  });
}

export interface ProjectFiles {
  files: ContextFile[];
  /** There may be more. */
  incomplete: boolean;
}

/** The AI context files of one project. Projects inside it have their own. */
export function useProjectFiles(project: Project) {
  const projects = useProjects();
  const { query: preferences } = usePreferences();
  const patterns = preferences.data?.ignorePatterns;
  const all = projects.data?.map(({ id, name, path }) => ({ id, name, path }));
  const files = useQuery({
    queryKey: queryKeys.context.inProject(project.id, all ?? [], patterns ?? []),
    queryFn: async ({ signal }): Promise<ProjectFiles> => {
      const { skipDirs } = scanFilters(undefined, patterns);
      const found = await findContext(
        all ?? [],
        // The other projects are only there to leave out nested ones.
        (path, contextPatterns) =>
          path === project.path
            ? findInProject(path, contextPatterns, skipDirs)
            : Promise.resolve({ files: [], incomplete: false }),
        () => signal.aborted,
      );
      const [problem] = found.problems;
      if (problem) throw new Error(problem.message);
      return { files: found.files, incomplete: found.incomplete.length > 0 };
    },
    enabled: all !== undefined && patterns !== undefined,
    staleTime: 0,
  });
  return { files, failed: [projects, preferences].find((query) => query.isError) };
}

/** Stops tracking a file. The file itself doesn't change. */
export function useDetach(project: Project) {
  const queryClient = useQueryClient();
  return async (targetPath: string) => {
    try {
      await detachFile(targetPath, kitIO(project.path));
    } finally {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.context.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.files.project(project.path) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.git.repo(project.path) }),
      ]);
    }
  };
}
