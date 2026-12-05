import type { ProjectStatus } from "@/core/activity/status";
import type { Project } from "@/core/types";
import { matchesQuery } from "./sizes";

/** Health buckets, findings and score (SPEC-phase-7.md §7). Nothing here changes a project. */

export const BUCKETS = ["at-risk", "safe-to-archive", "dormant", "active", "archived"] as const;
export type Bucket = (typeof BUCKETS)[number];

/** What could be lost if the folder were gone, from the worst. */
export const FINDINGS = [
  "no-git",
  "git-unknown",
  "no-remote",
  "unpushed",
  "uncommitted",
  "stash",
] as const;
export type Finding = (typeof FINDINGS)[number];

/** Points off the score of 100 for each finding. */
export const FINDING_WEIGHTS: Record<Finding, number> = {
  "no-git": 40,
  "git-unknown": 30,
  "no-remote": 25,
  unpushed: 25,
  uncommitted: 20,
  stash: 10,
};

export type TriageProject = Pick<
  Project,
  "id" | "name" | "path" | "missing" | "hasGit" | "git" | "lastActivityAt" | "archive"
>;

export interface TriageRow<P extends TriageProject> {
  project: P;
  bucket: Bucket;
  findings: Finding[];
  /** Null for an archived project: its folder may be gone (SPEC-phase-7.md §8). */
  score: number | null;
  /** Null when the activity isn't known yet. */
  status: ProjectStatus | null;
}

export function findingsOf(project: TriageProject): Finding[] {
  if (!project.hasGit) return ["no-git"];
  const { git } = project;
  const found: Finding[] = [];
  if (git === null || git.unpushedCount === null || git.stashCount === null) {
    found.push("git-unknown");
  }
  if (git === null) return found;
  if (git.remoteUrl === null) found.push("no-remote");
  if ((git.unpushedCount ?? 0) > 0) found.push("unpushed");
  if (git.dirtyCount + git.untrackedCount > 0) found.push("uncommitted");
  if ((git.stashCount ?? 0) > 0) found.push("stash");
  return found;
}

export function scoreOf(findings: readonly Finding[]): number {
  return Math.max(0, 100 - findings.reduce((sum, finding) => sum + FINDING_WEIGHTS[finding], 0));
}

export function bucketOf(status: ProjectStatus | null, findings: readonly Finding[]): Bucket {
  if (status === "active" || status === "recent") return "active";
  if (findings.length > 0) return "at-risk";
  // Activity that isn't known yet counts as dormant, so it's never safe to archive.
  return status === "stale" ? "safe-to-archive" : "dormant";
}

export interface Triage<P extends TriageProject> {
  rows: TriageRow<P>[];
  counts: Record<Bucket, number>;
  missing: number;
}

/**
 * Every project that isn't missing, with its bucket. Missing ones are only counted, unless
 * they were archived: a zipped project's folder is gone on purpose.
 */
export function triage<P extends TriageProject>(
  projects: readonly P[],
  statusOf: (project: P) => ProjectStatus | null,
): Triage<P> {
  const counts: Record<Bucket, number> = {
    "at-risk": 0,
    "safe-to-archive": 0,
    dormant: 0,
    active: 0,
    archived: 0,
  };
  const rows: TriageRow<P>[] = [];
  let missing = 0;
  for (const project of projects) {
    if (project.archive !== null) {
      counts.archived += 1;
      rows.push({ project, bucket: "archived", findings: [], score: null, status: null });
      continue;
    }
    if (project.missing) {
      missing += 1;
      continue;
    }
    const status = statusOf(project);
    const findings = findingsOf(project);
    const bucket = bucketOf(status, findings);
    counts[bucket] += 1;
    rows.push({ project, bucket, findings, score: scoreOf(findings), status });
  }
  return { rows, counts, missing };
}

export type TriageSort = "score" | "name" | "bucket" | "activity";

export interface TriageView {
  /** Empty shows every bucket. */
  buckets: readonly Bucket[];
  query: string;
  sort: TriageSort;
  descending: boolean;
}

export const DEFAULT_TRIAGE_VIEW: TriageView = {
  buckets: [],
  query: "",
  sort: "score",
  descending: false,
};

/** Filters and sorts rows. Ties go by name, A to Z unless sorting by name. */
export function viewTriageRows<P extends TriageProject>(
  rows: readonly TriageRow<P>[],
  view: TriageView,
): TriageRow<P>[] {
  const byName = (a: TriageRow<P>, b: TriageRow<P>) =>
    a.project.name.localeCompare(b.project.name) || a.project.path.localeCompare(b.project.path);
  const compare = (a: TriageRow<P>, b: TriageRow<P>): number => {
    switch (view.sort) {
      case "score":
        // Rows without a score are put last below.
        return (a.score ?? 0) - (b.score ?? 0);
      case "bucket":
        return BUCKETS.indexOf(a.bucket) - BUCKETS.indexOf(b.bucket);
      case "activity":
        // Unknown counts as the oldest.
        return (a.project.lastActivityAt ?? "").localeCompare(b.project.lastActivityAt ?? "");
      case "name":
        return 0;
    }
  };
  const direction = view.descending ? -1 : 1;
  // Without a score last, both ways.
  const unscored = (a: TriageRow<P>, b: TriageRow<P>) =>
    view.sort === "score" ? Number(a.score === null) - Number(b.score === null) : 0;
  return rows
    .filter(
      (row) =>
        (view.buckets.length === 0 || view.buckets.includes(row.bucket)) &&
        matchesQuery(view.query, row.project.name, row.project.path),
    )
    .sort(
      (a, b) =>
        unscored(a, b) ||
        compare(a, b) * direction ||
        byName(a, b) * (view.sort === "name" ? direction : 1),
    );
}
