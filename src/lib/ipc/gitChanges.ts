import { z } from "zod";
import type { ChangeKind, GitOperation, RepoChanges } from "@/core/git/changes";
import { call } from "./call";

/** `project` is absolute; other paths are relative to it, with `/`. */

export const kindSchema = z.enum([
  "added",
  "modified",
  "deleted",
  "renamed",
  "copied",
  "typeChanged",
]) satisfies z.ZodType<ChangeKind>;

export const operationSchema = z.enum([
  "merge",
  "rebase",
  "cherryPick",
  "revert",
]) satisfies z.ZodType<GitOperation>;

const changesSchema = z.object({
  changes: z.array(
    z.object({
      path: z.string(),
      original: z.string().nullable(),
      staged: kindSchema.nullable(),
      unstaged: kindSchema.nullable(),
      untracked: z.boolean(),
      conflict: z.boolean(),
      submodule: z.boolean(),
    }),
  ),
  total: z.number(),
  branch: z.string().nullable(),
  hasCommits: z.boolean(),
  operation: operationSchema.nullable(),
  identity: z.string().nullable(),
  trusted: z.boolean(),
}) satisfies z.ZodType<RepoChanges>;

export const diffSchema = z.object({ text: z.string(), truncated: z.boolean() });

/** Runs nothing from the repository. At most 5,000 changes. */
export function getChanges(project: string): Promise<RepoChanges> {
  return call("git_changes", changesSchema, { project });
}

/** One file, up to 1 MB. Runs nothing from the repository. */
export function getDiff(
  project: string,
  path: string,
  original: string | null,
  staged: boolean,
): Promise<z.infer<typeof diffSchema>> {
  return call("git_diff", diffSchema, { project, path, original, staged });
}

/**
 * Turns a project into a repository. Confirm it first. Fails if it's in a repository already.
 * It needs no trust, because nothing in the project runs, changes or is staged.
 */
export async function initRepository(project: string): Promise<void> {
  await call("git_init", z.null(), { project });
}

/** The writes fail with NOT_TRUSTED until the user trusts the repository. */
export async function stagePaths(project: string, paths: string[]): Promise<void> {
  await call("git_stage", z.null(), { project, paths });
}

export async function unstagePaths(project: string, paths: string[]): Promise<void> {
  await call("git_unstage", z.null(), { project, paths });
}

/** Commits what is staged. Returns the short hash. Hooks can take minutes. */
export function commitStaged(project: string, subject: string, body: string): Promise<string> {
  return call("git_commit", z.string(), { project, subject, body });
}

/** Opens a native question (in Rust). Resolves to whether the repository is trusted now. */
export function askForTrust(project: string): Promise<boolean> {
  return call("git_trust", z.boolean(), { project });
}

export function listTrusted(): Promise<string[]> {
  return call("git_trusted_list", z.array(z.string()));
}

/** Takes a path from `listTrusted`. */
export async function removeTrust(path: string): Promise<void> {
  await call("git_untrust", z.null(), { path });
}
