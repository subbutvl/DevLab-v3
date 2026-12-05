import { describe, expect, it } from "vitest";
import type { ProjectStatus } from "@/core/activity/status";
import {
  cleanupCandidates,
  cleanupOutcome,
  cleanupRequest,
  DEFAULT_CLEANUP_FILTERS,
  reviewCleanup,
  sortCandidates,
  type CleanupProject,
  type CleanupSort,
} from "./cleanup";
import type { ProjectSize } from "./sizes";

const MB = 1024 * 1024;

const project = (
  id: string,
  artifacts: string[],
  extra: Partial<CleanupProject> = {},
): CleanupProject => ({
  id,
  name: id,
  path: `/p/${id}`,
  lastActivityAt: null,
  dirModifiedAt: null,
  scannedAt: "2026-12-01T00:00:00.000Z",
  missing: false,
  artifacts: artifacts.map((path) => ({ name: path.split("/").pop() ?? path, path })),
  ...extra,
});

const size = (projectId: string, artifacts: Record<string, number>): ProjectSize => ({
  projectId,
  totalBytes: 1,
  files: 1,
  artifacts: Object.entries(artifacts).map(([path, bytes]) => ({ path, bytes })),
  unreadable: 0,
  links: 0,
  truncated: false,
  measuredAt: "2026-12-02T00:00:00.000Z",
});

const statuses: Record<string, ProjectStatus | null> = {
  old: "stale",
  quiet: "dormant",
  busy: "active",
  unknown: null,
  gone: "stale",
  new: "stale",
};
const statusOf = (p: CleanupProject) => statuses[p.id] ?? null;

describe("cleanup candidates", () => {
  const projects = [
    project("old", ["node_modules", "dist"]),
    project("quiet", ["target"]),
    project("busy", ["node_modules"]),
    project("unknown", ["bin"]),
    project("gone", ["node_modules"], { missing: true }),
    project("new", ["obj"]),
  ];
  const sizes = [
    size("old", { node_modules: 300 * MB, dist: 0 }),
    size("quiet", { target: 900 * MB }),
    size("busy", { node_modules: 50 * MB }),
    size("unknown", { bin: 20 * MB }),
    size("gone", { node_modules: 1000 * MB }),
  ];

  it("lists dormant and stale folders, the largest first, and the unmeasured ones apart", () => {
    const list = cleanupCandidates(projects, sizes, statusOf, DEFAULT_CLEANUP_FILTERS);
    expect(list.candidates.map((c) => `${c.project.id}/${c.path}`)).toEqual([
      "quiet/target",
      "old/node_modules",
      // Unknown activity counts as stale.
      "unknown/bin",
    ]);
    expect(list.unmeasured.map((p) => p.id)).toEqual(["new"]);
    // From every project that isn't missing.
    expect(list.names).toEqual(["bin", "dist", "node_modules", "obj", "target"]);
  });

  it("filters by status, name and size", () => {
    const list = cleanupCandidates(projects, sizes, statusOf, {
      statuses: ["active", "stale"],
      hiddenNames: ["bin"],
      minBytes: 100 * MB,
      query: "",
    });
    expect(list.candidates.map((c) => `${c.project.id}/${c.path}`)).toEqual(["old/node_modules"]);
    const none = cleanupCandidates(projects, sizes, statusOf, {
      ...DEFAULT_CLEANUP_FILTERS,
      statuses: [],
    });
    expect(none.candidates).toEqual([]);
    expect(none.unmeasured).toEqual([]);
  });

  it("searches the project's name and path, and the folder", () => {
    const search = (query: string) =>
      cleanupCandidates(projects, sizes, statusOf, {
        ...DEFAULT_CLEANUP_FILTERS,
        query,
      }).candidates.map((c) => `${c.project.id}/${c.path}`);
    expect(search("TARGET")).toEqual(["quiet/target"]);
    expect(search("/p/old node")).toEqual(["old/node_modules"]);
    expect(search("nothing")).toEqual([]);
  });

  it("offers to measure only the projects that match the search", () => {
    const waiting = (query: string) =>
      cleanupCandidates(projects, sizes, statusOf, {
        ...DEFAULT_CLEANUP_FILTERS,
        query,
      }).unmeasured.map((p) => p.id);
    expect(waiting("")).toEqual(["new"]);
    // The project's name or path, or one of its build folders.
    expect(waiting("NEW")).toEqual(["new"]);
    expect(waiting("obj")).toEqual(["new"]);
    expect(waiting("target")).toEqual([]);
  });

  it("sorts by size, name or activity, both ways", () => {
    const { candidates } = cleanupCandidates(projects, sizes, statusOf, {
      ...DEFAULT_CLEANUP_FILTERS,
      statuses: ["active", "dormant", "stale"],
    });
    const order = (sort: CleanupSort, descending: boolean) =>
      sortCandidates(candidates, sort, descending).map((c) => c.project.id);
    expect(order("size", true)).toEqual(["quiet", "old", "busy", "unknown"]);
    expect(order("size", false)).toEqual(["unknown", "busy", "old", "quiet"]);
    expect(order("name", false)).toEqual(["busy", "old", "quiet", "unknown"]);
    expect(order("activity", false)).toEqual(["busy", "quiet", "old", "unknown"]);
  });
});

describe("checking and moving", () => {
  const a = { path: "/p/a" };
  const b = { path: "/p/b" };
  const folders = [
    { project: a, path: "node_modules" },
    { project: b, path: "dist" },
    { project: a, path: "build" },
  ];

  it("groups the folders by project", () => {
    expect(cleanupRequest(folders)).toEqual([
      { path: "/p/a", artifacts: ["node_modules", "build"] },
      { path: "/p/b", artifacts: ["dist"] },
    ]);
  });

  it("sorts the checked folders into those that move and those that stay", () => {
    const review = reviewCleanup(folders, [
      {
        path: "/p/a",
        error: null,
        folders: [
          { path: "node_modules", bytes: 5, error: null },
          // Stays even with a size.
          { path: "build", bytes: 3, error: { message: "Git tracks files in it." } },
        ],
      },
      { path: "/p/b", error: null, folders: [{ path: "dist", bytes: 9, error: null }] },
    ]);
    expect(review.move.map((f) => [f.path, f.bytes])).toEqual([
      ["dist", 9],
      ["node_modules", 5],
    ]);
    expect(review.stay).toEqual([{ project: a, path: "build", reason: "Git tracks files in it." }]);
    expect(review.totalBytes).toBe(14);
    expect(review.cancelled).toBe(false);
  });

  it("keeps all folders of a project that was refused, and notices a cancel", () => {
    const review = reviewCleanup(folders, [
      { path: "/p/a", error: { message: "Not allowed." }, folders: [] },
    ]);
    expect(review.stay.map((f) => f.path)).toEqual(["node_modules", "build"]);
    expect(review.move).toEqual([]);
    expect(review.cancelled).toBe(true);
  });

  it("counts what was moved and what wasn't", () => {
    const confirmed = [
      { project: a, path: "node_modules", bytes: 5 },
      { project: b, path: "dist", bytes: 9 },
      { project: a, path: "build", bytes: 2 },
    ];
    const outcome = cleanupOutcome(confirmed, [
      {
        path: "/p/a",
        error: null,
        folders: [{ path: "node_modules", bytes: null, error: null }],
      },
      {
        path: "/p/b",
        error: null,
        folders: [{ path: "dist", bytes: null, error: { message: "It's open." } }],
      },
    ]);
    expect(outcome.moved.map((f) => f.path)).toEqual(["node_modules"]);
    expect(outcome.failed).toEqual([{ project: b, path: "dist", reason: "It's open." }]);
    expect(outcome.freedBytes).toBe(5);
    // "build" has no result: cancelled before it.
    expect(outcome.cancelled).toBe(true);
  });
});
