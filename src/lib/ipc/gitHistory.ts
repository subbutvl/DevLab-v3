import { z } from "zod";
import { call } from "./call";
import { diffSchema, kindSchema } from "./gitChanges";

/** Commits. These only read, and run nothing from the repository. */

/** Rust limits dates to what JavaScript can hold. */
const dateSchema = z.number().transform((ms) => new Date(ms).toISOString());

const startSchema = z.object({
  start: z.array(z.string()),
  labels: z.array(
    z.object({
      hash: z.string(),
      name: z.string(),
      kind: z.enum(["head", "branch", "remote", "tag"]),
    }),
  ),
  incomplete: z.boolean(),
});

export const pageSchema = z.object({
  commits: z.array(
    z
      .object({
        hash: z.string(),
        parents: z.array(z.string()),
        author: z.string(),
        timeMs: dateSchema,
        subject: z.string(),
      })
      .transform(({ timeMs, ...rest }) => ({ ...rest, date: timeMs })),
  ),
  more: z.boolean(),
});

const infoSchema = z
  .object({
    hash: z.string(),
    parents: z.array(z.string()),
    author: z.string(),
    committer: z.string(),
    authorTimeMs: dateSchema,
    commitTimeMs: dateSchema,
    message: z.string(),
    files: z.array(
      z.object({ path: z.string(), original: z.string().nullable(), kind: kindSchema }),
    ),
    totalFiles: z.number(),
  })
  .transform(({ authorTimeMs, commitTimeMs, ...rest }) => ({
    ...rest,
    authorDate: authorTimeMs,
    commitDate: commitTimeMs,
  }));

/**
 * The commits where the history starts now, and the names of branches and tags (up to
 * 2,000). `all` includes every branch, not just the current one.
 */
export function getHistoryStart(project: string, all: boolean) {
  return call("git_history_start", startSchema, { project, all });
}

/** Up to 100 commits. With the same `start`, a page never changes. */
export function getLogPage(project: string, start: readonly string[], skip: number) {
  return call("git_log", pageSchema, { project, start, skip });
}

/** With up to 5,000 files. Merges are compared with their first parent. */
export function getCommitInfo(project: string, hash: string) {
  return call("git_commit_info", infoSchema, { project, hash });
}

/** One file of a commit, up to 1 MB. */
export function getCommitDiff(
  project: string,
  hash: string,
  path: string,
  original: string | null,
) {
  return call("git_commit_diff", diffSchema, { project, hash, path, original });
}
