import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { z } from "zod";
import { call, msToIso } from "./call";
import { operationSchema } from "./gitChanges";

/** Remotes and branches. `project` is absolute. All but `getRefs` need a trusted repository. */

const branchSchema = z
  .object({
    reference: z.string(),
    name: z.string(),
    remote: z.string().nullable(),
    current: z.boolean(),
    timeMs: z.number(),
    subject: z.string(),
  })
  .transform(({ timeMs, ...rest }) => ({ ...rest, date: msToIso(timeMs) }));

const refsSchema = z.object({
  current: z.string().nullable(),
  hasCommits: z.boolean(),
  operation: operationSchema.nullable(),
  upstream: z
    .object({
      remote: z.string(),
      branch: z.string(),
      gone: z.boolean(),
      ahead: z.number(),
      behind: z.number(),
    })
    .nullable(),
  fetchFrom: z.string().nullable(),
  fetchProblem: z.string().nullable(),
  pullProblem: z.string().nullable(),
  pushTo: z
    .object({
      remote: z.string(),
      branch: z.string(),
      urls: z.array(z.string()),
      first: z.boolean(),
    })
    .nullable(),
  pushProblem: z.string().nullable(),
  branches: z.array(branchSchema),
  total: z.number(),
});

const progressSchema = z.object({
  project: z.string(),
  step: z.string(),
  percent: z.number(),
});

export type GitProgress = z.infer<typeof progressSchema>;

export const GIT_PROGRESS_EVENT = "git://progress";

export function onGitProgress(handler: (progress: GitProgress) => void): Promise<UnlistenFn> {
  return listen<unknown>(GIT_PROGRESS_EVENT, (event) => {
    const parsed = progressSchema.safeParse(event.payload);
    if (parsed.success) handler(parsed.data);
  });
}

/** Reads only: nothing is fetched. At most 2,000 branches. */
export function getRefs(project: string): Promise<z.output<typeof refsSchema>> {
  return call("git_refs", refsSchema, { project });
}

export async function fetchRemote(project: string): Promise<void> {
  await call("git_fetch", z.null(), { project });
}

/** Never merges. `branch` is the current one, as the user saw it. */
export function pullBranch(project: string, branch: string): Promise<"upToDate" | "updated"> {
  return call("git_pull", z.enum(["upToDate", "updated"]), { project, branch });
}

/** `first`: the user confirmed the first push. Never replaces commits on the remote. */
export async function pushBranch(project: string, branch: string, first: boolean): Promise<void> {
  await call("git_push", z.null(), { project, branch, first });
}

/** Stops a fetch, pull or push, which then fails with CANCELLED. */
export function cancelGit(project: string): Promise<boolean> {
  return call("git_cancel", z.boolean(), { project });
}

/** `reference` comes from `getRefs`. `confirmed`: the user saw the uncommitted changes. */
export async function switchBranch(
  project: string,
  reference: string,
  confirmed: boolean,
): Promise<void> {
  await call("git_switch", z.null(), { project, reference, confirmed });
}

/** From the current commit. Also switches to it. */
export async function createBranch(project: string, name: string): Promise<void> {
  await call("git_branch_create", z.null(), { project, name });
}
