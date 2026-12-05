import { z } from "zod";
import type { GitSummary } from "@/core/types";
import { call, msToIso } from "./call";

const gitSummarySchema = z
  .object({
    branch: z.string().nullable(),
    detached: z.boolean(),
    lastCommitMs: z.number().nullable(),
    lastCommitMessage: z.string().nullable(),
    dirtyCount: z.number().int(),
    untrackedCount: z.number().int(),
    remoteUrl: z.string().nullable(),
    ahead: z.number().int(),
    behind: z.number().int(),
    unpushedCount: z.number().int().nullable(),
    stashCount: z.number().int(),
    newestChangeMs: z.number().nullable(),
  })
  .transform(({ lastCommitMs, newestChangeMs, ...rest }) => {
    const summary: GitSummary = { ...rest, lastCommitAt: msToIso(lastCommitMs) };
    return { summary, newestChangeAt: msToIso(newestChangeMs) };
  });

/** The installed git version, or null if git is missing. */
export function getGitVersion(): Promise<string | null> {
  return call("git_version", z.string().nullable());
}

/** Read-only summary, or null if the folder isn't a repository. Takes up to 5 seconds. */
export function getGitSummary(path: string, skipDirs: string[]) {
  return call("git_summary", gitSummarySchema.nullable(), { path, skipDirs });
}
