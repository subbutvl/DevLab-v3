import { describe, expect, it } from "vitest";
import type { ProjectStatus } from "@/core/activity/status";
import type { GitSummary } from "@/core/types";
import { makeGit } from "@/test/factories";
import {
  bucketOf,
  DEFAULT_TRIAGE_VIEW,
  findingsOf,
  scoreOf,
  triage,
  viewTriageRows,
  type TriageProject,
  type TriageView,
} from "./triage";

const project = (
  id: string,
  git: Partial<GitSummary> | null | "none",
  lastActivityAt: string | null = "2026-01-01T00:00:00.000Z",
  missing = false,
): TriageProject => ({
  id,
  name: id,
  path: `/p/${id}`,
  missing,
  hasGit: git !== "none",
  git: git === "none" || git === null ? null : makeGit(git),
  lastActivityAt,
});

describe("findings", () => {
  it("finds what could be lost", () => {
    expect(findingsOf(project("clean", {}))).toEqual([]);
    expect(findingsOf(project("plain", "none"))).toEqual(["no-git"]);
    expect(findingsOf(project("unreadable", null))).toEqual(["git-unknown"]);
    expect(
      findingsOf(
        project("all", {
          remoteUrl: null,
          unpushedCount: 3,
          dirtyCount: 0,
          untrackedCount: 1,
          stashCount: 2,
        }),
      ),
    ).toEqual(["no-remote", "unpushed", "uncommitted", "stash"]);
    expect(findingsOf(project("changed", { dirtyCount: 1 }))).toEqual(["uncommitted"]);
  });

  it("counts a summary from before the counts were read as unknown", () => {
    expect(findingsOf(project("old", { unpushedCount: null }))).toEqual(["git-unknown"]);
    expect(findingsOf(project("old", { stashCount: null }))).toEqual(["git-unknown"]);
  });

  it("scores how safe the work is, never below 0", () => {
    expect(scoreOf([])).toBe(100);
    expect(scoreOf(["no-git"])).toBe(60);
    expect(scoreOf(["no-remote", "unpushed"])).toBe(50);
    expect(scoreOf(["git-unknown", "no-remote", "unpushed", "uncommitted", "stash"])).toBe(0);
  });
});

describe("buckets", () => {
  const cases: [ProjectStatus | null, boolean, string][] = [
    ["active", false, "active"],
    ["recent", true, "active"],
    ["dormant", false, "dormant"],
    ["dormant", true, "at-risk"],
    ["stale", false, "safe-to-archive"],
    ["stale", true, "at-risk"],
    // Not known yet: never safe to archive.
    [null, false, "dormant"],
    [null, true, "at-risk"],
  ];
  it.each(cases)("%s with findings %s is %s", (status, found, bucket) => {
    expect(bucketOf(status, found ? ["stash"] : [])).toBe(bucket);
  });

  it("sorts every project that isn't missing, and counts the missing ones", () => {
    const statuses: Record<string, ProjectStatus | null> = {
      busy: "active",
      quiet: "dormant",
      old: "stale",
      lost: "stale",
      gone: "stale",
    };
    const result = triage(
      [
        project("busy", { dirtyCount: 4 }),
        project("quiet", {}),
        project("old", {}),
        project("lost", { remoteUrl: null }),
        project("gone", {}, null, true),
      ],
      (p) => statuses[p.id] ?? null,
    );
    expect(result.rows.map((row) => [row.project.id, row.bucket, row.score])).toEqual([
      ["busy", "active", 80],
      ["quiet", "dormant", 100],
      ["old", "safe-to-archive", 100],
      ["lost", "at-risk", 75],
    ]);
    expect(result.counts).toEqual({ "at-risk": 1, "safe-to-archive": 1, dormant: 1, active: 1 });
    expect(result.missing).toBe(1);
  });
});

describe("the list", () => {
  const { rows } = triage(
    [
      project("beta", { remoteUrl: null }, "2026-03-01T00:00:00.000Z"),
      project("alpha", {}, "2026-02-01T00:00:00.000Z"),
      project("gamma", "none", null),
      project("delta", {}, "2026-04-01T00:00:00.000Z"),
    ],
    (p) => (p.id === "delta" ? "active" : p.lastActivityAt === null ? null : "stale"),
  );
  const ids = (view: Partial<TriageView>) =>
    viewTriageRows(rows, { ...DEFAULT_TRIAGE_VIEW, ...view }).map((row) => row.project.id);

  it("starts with the lowest score, and sorts by each column both ways", () => {
    expect(ids({})).toEqual(["gamma", "beta", "alpha", "delta"]);
    // Ties stay A to Z.
    expect(ids({ descending: true })).toEqual(["alpha", "delta", "beta", "gamma"]);
    expect(ids({ sort: "name" })).toEqual(["alpha", "beta", "delta", "gamma"]);
    expect(ids({ sort: "name", descending: true })).toEqual(["gamma", "delta", "beta", "alpha"]);
    expect(ids({ sort: "bucket" })).toEqual(["beta", "gamma", "alpha", "delta"]);
    // Unknown activity counts as the oldest.
    expect(ids({ sort: "activity", descending: true })).toEqual([
      "delta",
      "beta",
      "alpha",
      "gamma",
    ]);
  });

  it("filters by buckets and searches the name and path", () => {
    expect(ids({ buckets: ["at-risk"] })).toEqual(["gamma", "beta"]);
    expect(ids({ buckets: ["active", "safe-to-archive"] })).toEqual(["alpha", "delta"]);
    expect(ids({ query: "/P/ALP" })).toEqual(["alpha"]);
    expect(ids({ query: "nothing" })).toEqual([]);
  });
});
