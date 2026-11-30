import { describe, expect, it } from "vitest";
import {
  branchLabel,
  MAX_BRANCH_RESULTS,
  searchBranches,
  syncState,
  type Branch,
  type RepoRefs,
  type Upstream,
} from "./refs";

const upstream = (extra: Partial<Upstream> = {}): Upstream => ({
  remote: "origin",
  branch: "main",
  gone: false,
  ahead: 0,
  behind: 0,
  ...extra,
});

const branch = (name: string, remote: string | null = null): Branch => ({
  reference: remote === null ? `refs/heads/${name}` : `refs/remotes/${remote}/${name}`,
  name,
  remote,
  current: false,
  date: null,
  subject: "",
});

const refs = (extra: Partial<RepoRefs> = {}): RepoRefs => ({
  current: "main",
  hasCommits: true,
  operation: null,
  upstream: upstream(),
  fetchFrom: "origin",
  fetchProblem: null,
  pullProblem: null,
  pushTo: { remote: "origin", branch: "main", urls: [], first: false },
  pushProblem: null,
  branches: [],
  total: 0,
  ...extra,
});

describe("syncState", () => {
  it("compares with the remote branch", () => {
    expect(syncState(refs())).toEqual({
      summary: "Up to date with origin/main",
      fetch: null,
      pull: null, // it fetches first, so there may be something
      push: "There is nothing to push",
      handOff: null,
    });
    const ahead = syncState(refs({ upstream: upstream({ ahead: 2 }) }));
    expect(ahead).toMatchObject({ summary: "2 to push (origin/main)", push: null });
  });

  it("hands off when both sides have new commits", () => {
    const state = syncState(refs({ upstream: upstream({ ahead: 1, behind: 3 }) }));
    expect(state.summary).toBe("1 to push, 3 to pull (origin/main)");
    expect(state.pull).not.toBeNull();
    expect(state.push).not.toBeNull();
    expect(state.handOff).toContain("Merge or rebase");
  });

  it("allows a first push, also when the remote branch was deleted", () => {
    const pushTo = { remote: "origin", branch: "main", urls: [], first: true };
    const first = syncState(refs({ upstream: null, pullProblem: "None", pushTo }));
    expect(first).toMatchObject({ summary: "Only on this computer", push: null, handOff: null });
    const gone = syncState(refs({ upstream: upstream({ gone: true }), pushTo }));
    expect(gone.push).toBeNull();
    expect(gone.pull).toContain("doesn't exist any more");
  });

  it("explains unusual settings, but not a missing remote", () => {
    const named = syncState(
      refs({ upstream: upstream({ ahead: 1 }), pushTo: null, pushProblem: "Other name" }),
    );
    expect(named).toMatchObject({ push: "Other name" });
    expect(named.handOff).toContain("Other name.");
    const fetch = syncState(refs({ fetchProblem: "Unsafe" }));
    expect(fetch.handOff).toContain("Unsafe.");

    const none = { upstream: null, fetchFrom: null, pushTo: null };
    const missing = refs({ ...none, fetchProblem: "No remote", pushProblem: "No remote" });
    expect(syncState(missing)).toMatchObject({ fetch: "No remote", handOff: null });
    expect(syncState(refs({ current: null, upstream: null })).summary).toBe("Not on a branch");
    const local = refs({ upstream: upstream({ remote: "." }) });
    expect(syncState(local).summary).toBe("Follows a local branch");
  });
});

describe("searchBranches", () => {
  const list = refs({
    branches: [
      branch("Feature", "origin"),
      branch("new", "origin"),
      branch("main"),
      branch("feature"),
      branch("main", "origin"),
    ],
  });
  const labels = (query: string) => searchBranches(list, query).branches.map(branchLabel);

  it("lists local branches first, and remote ones without a local one", () => {
    expect(labels("")).toEqual(["main", "feature", "origin/new"]);
    expect(labels(" ORIGIN/ ")).toEqual(["origin/new"]);
    expect(labels("nothing")).toEqual([]);
  });

  it("offers a new branch unless there is a local one with that name", () => {
    expect(searchBranches(list, "").create).toBeNull();
    expect(searchBranches(list, " fix/it ").create).toBe("fix/it");
    expect(searchBranches(list, "MAIN").create).toBeNull();
  });

  it("limits the list but counts everything", () => {
    const many = Array.from({ length: 150 }, (_, index) => branch(`b${String(index)}`));
    const found = searchBranches(refs({ branches: many }), "b");
    expect(found.branches).toHaveLength(MAX_BRANCH_RESULTS);
    expect(found.matches).toBe(150);
  });
});
