import { ProjectUnavailableError, type ActivityIO } from "@/core/activity/read";
import { AppError } from "./errors";
import { getGitSummary } from "./git";
import { getNewestFileTime } from "./project";

const MAX_FILES = 5_000;

/** Turns "folder gone" and "folder not allowed" into errors that core understands. */
export async function withFolderErrors<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    if (error instanceof AppError) {
      if (error.code === "NOT_FOUND") throw new ProjectUnavailableError("missing");
      if (error.code === "NOT_ALLOWED") throw new ProjectUnavailableError("not-allowed");
      // The tooltip needs git's own reason, such as "bad object HEAD".
      if (error.detail) throw new Error(`${error.message} ${error.detail}`, { cause: error });
    }
    throw error;
  }
}

/** The real I/O for `core/activity`. `skipDirs` comes from `scanFilters`. */
export function createActivityIO(gitInstalled: boolean, skipDirs: string[]): ActivityIO {
  return {
    readGit: gitInstalled ? (path) => withFolderErrors(getGitSummary(path, skipDirs)) : null,
    newestFileAt: (path) => withFolderErrors(getNewestFileTime(path, skipDirs, MAX_FILES)),
  };
}
