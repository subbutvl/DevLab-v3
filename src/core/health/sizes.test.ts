import { describe, expect, it } from "vitest";
import {
  collectSizes,
  DEFAULT_SIZE_VIEW,
  sizeRows,
  sizeTotals,
  viewSizeRows,
  type ProjectSize,
  type SizedProject,
  type SizeView,
} from "./sizes";

const project = (id: string, changed: string | null = null): SizedProject => ({
  id,
  name: id,
  path: `/p/${id}`,
  lastActivityAt: changed,
  dirModifiedAt: null,
  scannedAt: "2026-12-01T00:00:00.000Z",
});

const size = (projectId: string, total: number, artifacts: number[] = []): ProjectSize => ({
  projectId,
  totalBytes: total,
  files: 1,
  artifacts: artifacts.map((bytes, i) => ({ path: `a${i}`, bytes })),
  unreadable: 0,
  links: 0,
  truncated: false,
  measuredAt: "2026-12-02T10:00:00.000Z",
});

describe("disk sizes", () => {
  it("lists the largest first, and projects without a size last by name", () => {
    const rows = sizeRows(
      [project("b"), project("small"), project("a"), project("big")],
      [size("small", 10), size("big", 900, [500, 100])],
    );
    expect(rows.map((row) => row.project.id)).toEqual(["big", "small", "a", "b"]);
    expect(rows[0]?.artifactBytes).toBe(600);
    expect(sizeTotals(rows)).toEqual({ measured: 2, totalBytes: 910, artifactBytes: 600 });
  });

  it("says when a size is older than the project's last change", () => {
    const [changed, same] = sizeRows(
      [project("changed", "2026-12-02T11:00:00.000Z"), project("same", "2026-12-01T00:00:00.000Z")],
      [size("changed", 2), size("same", 1)],
    );
    expect(changed?.old).toBe(true);
    expect(same?.old).toBe(false);
    const folder = { ...project("folder"), dirModifiedAt: "2026-12-03T00:00:00.000Z" };
    expect(sizeRows([folder], [size("folder", 1)])[0]?.old).toBe(true);
    // A scan after the size was measured makes it old too.
    const rescanned = { ...project("rescanned"), scannedAt: "2026-12-02T11:00:00.000Z" };
    expect(sizeRows([rescanned], [size("rescanned", 1)])[0]?.old).toBe(true);
  });

  it("says when a size is incomplete", () => {
    const rows = sizeRows(
      [project("cut"), project("locked"), project("fine")],
      [
        { ...size("cut", 3), truncated: true },
        { ...size("locked", 2), unreadable: 1 },
        size("fine", 1),
      ],
    );
    expect(rows.map((row) => row.incomplete)).toEqual([true, true, false]);
  });
});

describe("collecting what was measured", () => {
  const measured = (totalBytes: number, cancelled = false) => ({
    measurement: {
      totalBytes,
      files: 1,
      artifacts: [],
      unreadable: 0,
      links: 0,
      truncated: false,
      cancelled,
    },
    error: null,
  });
  const projects = [project("a"), project("b"), project("c"), project("d")];
  const NOW = "2026-12-02T12:00:00.000Z";

  it("stores the measured ones, and lists the ones that failed", () => {
    const collected = collectSizes(
      projects,
      [measured(5), { measurement: null, error: { message: "Gone." } }, measured(7), measured(9)],
      NOW,
    );
    expect(collected.sizes.map((s) => [s.projectId, s.totalBytes, s.measuredAt])).toEqual([
      ["a", 5, NOW],
      ["c", 7, NOW],
      ["d", 9, NOW],
    ]);
    expect(collected.failed).toEqual([{ name: "b", message: "Gone." }]);
    expect(collected.cancelled).toBe(false);
  });

  it("doesn't store a project that was only partly measured", () => {
    const collected = collectSizes(projects, [measured(5), measured(2, true)], NOW);
    expect(collected.sizes.map((s) => s.projectId)).toEqual(["a"]);
    expect(collected.cancelled).toBe(true);
    // Missing results also mean that it was cancelled.
    expect(collectSizes(projects, [measured(5)], NOW).cancelled).toBe(true);
  });
});

describe("sorting, filtering and searching sizes", () => {
  const rows = sizeRows(
    [
      { ...project("beta"), path: "/work/beta" },
      { ...project("alpha"), path: "/home/alpha" },
      { ...project("gamma"), path: "/work/gamma" },
      project("waiting-b"),
      project("waiting-a"),
      { ...project("old"), lastActivityAt: "2026-12-03T00:00:00.000Z" },
    ],
    [
      size("beta", 300, [10]),
      { ...size("alpha", 200, [150]), measuredAt: "2026-12-02T11:00:00.000Z" },
      { ...size("gamma", 100, [50]), unreadable: 1 },
      size("old", 50),
    ],
  );
  const ids = (view: Partial<SizeView>) =>
    viewSizeRows(rows, { ...DEFAULT_SIZE_VIEW, ...view }).map((row) => row.project.id);

  it("sorts each way, and keeps projects without a size last, by name", () => {
    expect(ids({})).toEqual(["beta", "alpha", "gamma", "old", "waiting-a", "waiting-b"]);
    expect(ids({ descending: false })).toEqual([
      "old",
      "gamma",
      "alpha",
      "beta",
      "waiting-a",
      "waiting-b",
    ]);
    expect(ids({ sort: "artifacts" })).toEqual([
      "alpha",
      "gamma",
      "beta",
      "old",
      "waiting-a",
      "waiting-b",
    ]);
    expect(ids({ sort: "measured" })[0]).toBe("alpha");
    expect(ids({ sort: "name", descending: false })).toEqual([
      "alpha",
      "beta",
      "gamma",
      "old",
      "waiting-a",
      "waiting-b",
    ]);
    // Without a size still last, in the order of the names.
    expect(ids({ sort: "name" })).toEqual([
      "old",
      "gamma",
      "beta",
      "alpha",
      "waiting-b",
      "waiting-a",
    ]);
  });

  it("filters by what is known and searches the name and path", () => {
    expect(ids({ show: "measured" })).toHaveLength(4);
    expect(ids({ show: "unmeasured" })).toEqual(["waiting-a", "waiting-b"]);
    expect(ids({ show: "old" })).toEqual(["old"]);
    expect(ids({ show: "incomplete" })).toEqual(["gamma"]);
    expect(ids({ query: "WORK" })).toEqual(["beta", "gamma"]);
    expect(ids({ query: "work gam" })).toEqual(["gamma"]);
    expect(ids({ query: "  " })).toHaveLength(6);
  });
});
