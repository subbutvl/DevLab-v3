import { describe, expect, it } from "vitest";
import type { Change, RepoChanges } from "./changes";
import { firstCommit, unexpectedStaged } from "./firstCommit";

const change = (path: string, extra: Partial<Change> = {}): Change => ({
  path,
  original: null,
  staged: null,
  unstaged: null,
  untracked: true,
  conflict: false,
  submodule: false,
  ...extra,
});

const repo = (changes: Change[], extra: Partial<RepoChanges> = {}): RepoChanges => ({
  changes,
  total: changes.length,
  branch: "main",
  hasCommits: false,
  operation: null,
  identity: "Me <me@example.com>",
  trusted: false,
  ...extra,
});

describe("firstCommit", () => {
  it("has every file, and only stages what isn't staged yet", () => {
    const found = repo([
      change("a.txt"),
      change("b.txt", { untracked: false, staged: "added" }),
      change("c.txt", { untracked: false, staged: "added", unstaged: "modified" }),
    ]);
    expect(firstCommit(found)).toEqual({
      paths: ["a.txt", "b.txt", "c.txt"],
      toStage: ["a.txt", "c.txt"],
      problem: null,
    });
  });

  it.each<[string, RepoChanges]>([
    ["already has a commit", repo([change("a")], { hasCommits: true })],
    ["nothing to commit", repo([])],
    ["too many files", repo([change("a")], { total: 2 })],
    ["in progress", repo([change("a")], { operation: "merge" })],
    ["in progress", repo([change("a", { conflict: true })])],
    ["another repository", repo([change("a"), change("lib/")])],
    ["another repository", repo([change("lib", { submodule: true })])],
    ["name and email", repo([change("a")], { identity: null })],
  ])("can't be made: %s", (reason, found) => {
    expect(firstCommit(found).problem).toContain(reason);
  });
});

describe("unexpectedStaged", () => {
  it("finds only staged files that weren't shown", () => {
    const now = repo([
      change("a", { untracked: false, staged: "added" }),
      change("later", { untracked: false, staged: "added" }),
      change("not-staged"),
    ]);
    expect(unexpectedStaged(now, ["a"])).toEqual(["later"]);
    expect(unexpectedStaged(now, ["a", "later"])).toEqual([]);
  });
});
