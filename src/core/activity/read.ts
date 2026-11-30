import type { GitSummary, ProjectActivity } from "../types";
import { mapLimit } from "../utils/mapLimit";

/** Reading a project's git summary and activity (docs/ARCHITECTURE.md). */

/** Projects read at the same time (SPEC-phase-1.md §6). */
export const ACTIVITY_CONCURRENCY = 8;

/** The folder itself can't be read, so nothing can be said about its git or activity. */
export class ProjectUnavailableError extends Error {
  /** "missing": the folder is gone. "not-allowed": it's outside the scan folders. */
  readonly reason: "missing" | "not-allowed";

  constructor(reason: "missing" | "not-allowed") {
    super(reason === "missing" ? "The folder is gone." : "The folder is outside the scan roots.");
    this.name = "ProjectUnavailableError";
    this.reason = reason;
  }
}

/** Injected I/O. Both functions throw ProjectUnavailableError if the folder can't be read. */
export interface ActivityIO {
  /** Null when git isn't installed. Resolves to null if the folder isn't a repository. */
  readGit:
    | ((path: string) => Promise<{ summary: GitSummary; newestChangeAt: string | null } | null>)
    | null;
  /** Newest file time, or null if there are no files. */
  newestFileAt: (path: string) => Promise<string | null>;
}

/** What is known about the project so far. Drafts and projects both fit. */
export interface ActivityInput {
  path: string;
  hasGit: boolean;
  dirModifiedAt: string | null;
  git?: GitSummary | null;
  lastActivityAt?: string | null;
  activitySource?: ProjectActivity["activitySource"];
}

/** ISO 8601 strings in UTC compare as text. */
function later(a: string, b: string | null): string {
  return b !== null && b > a ? b : a;
}

export async function readActivity(
  project: ActivityInput,
  io: ActivityIO,
): Promise<ProjectActivity> {
  let hasGit = project.hasGit;
  let git: GitSummary | null = null;
  let gitError: string | null = null;
  let newestChangeAt: string | null = null;

  if (io.readGit === null) {
    git = project.git ?? null; // keep what we knew until git is back
  } else {
    try {
      const result = await io.readGit(project.path);
      hasGit = result !== null;
      git = result?.summary ?? null;
      newestChangeAt = result?.newestChangeAt ?? null;
    } catch (error) {
      if (error instanceof ProjectUnavailableError) throw error;
      hasGit = true; // git is only asked when there is a .git
      gitError = error instanceof Error ? error.message : String(error);
    }
  }

  const gitWasRead = io.readGit !== null && gitError === null;
  if (gitWasRead && git?.lastCommitAt) {
    return {
      hasGit,
      git,
      gitError,
      lastActivityAt: later(git.lastCommitAt, newestChangeAt),
      activitySource: "git",
    };
  }

  // Git couldn't be read this time. The last commit we saw says more than file times do:
  // a fresh clone, for example, has only new files.
  const known = project.activitySource === "git" ? (project.lastActivityAt ?? null) : null;
  if (!gitWasRead && hasGit && known !== null) {
    return { hasGit, git, gitError, lastActivityAt: known, activitySource: "git" };
  }

  const lastActivityAt = (await io.newestFileAt(project.path)) ?? project.dirModifiedAt;
  return {
    hasGit,
    git,
    gitError,
    lastActivityAt,
    activitySource: lastActivityAt === null ? null : "files",
  };
}

export type ActivityResult<T> =
  | { kind: "read"; project: T; activity: ProjectActivity }
  | { kind: "missing"; project: T }
  /** Not read; what is stored stays as it is. */
  | { kind: "skipped"; project: T; error: string | null };

export interface ReadActivitiesOptions {
  concurrency?: number;
  onProgress?: (done: number, total: number) => void;
  /** Checked before each project. */
  shouldStop?: () => boolean;
}

/** Reads many projects. One that fails never stops the others. */
export function readActivities<T extends ActivityInput>(
  projects: readonly T[],
  io: ActivityIO,
  options: ReadActivitiesOptions = {},
): Promise<ActivityResult<T>[]> {
  const { concurrency = ACTIVITY_CONCURRENCY, onProgress, shouldStop } = options;
  let done = 0;

  const readOne = async (project: T): Promise<ActivityResult<T>> => {
    if (shouldStop?.()) return { kind: "skipped", project, error: null };
    try {
      return { kind: "read", project, activity: await readActivity(project, io) };
    } catch (error) {
      if (error instanceof ProjectUnavailableError) {
        return error.reason === "missing"
          ? { kind: "missing", project }
          : { kind: "skipped", project, error: null };
      }
      return {
        kind: "skipped",
        project,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  };

  return mapLimit(projects, concurrency, async (project) => {
    const result = await readOne(project);
    done += 1;
    onProgress?.(done, projects.length);
    return result;
  });
}
