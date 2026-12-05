import { describe, expect, it } from "vitest";
import type { DependencyReport, StackProvider } from "@/core/providers/types";
import { makeProject, makeStack } from "@/test/factories";
import {
  DEFAULT_DEPENDENCY_VIEW,
  dependencyRows,
  runtimeState,
  viewDependencyRows,
  worstSeverity,
  type StoredCheck,
} from "./dependencies";

const NOW = new Date("2026-12-05T10:00:00.000Z");

/** A stack that can be checked unless its package manager is "other". */
const provider: StackProvider = {
  id: "node",
  displayName: "Test",
  priority: 1,
  markers: [],
  artifactDirs: [],
  iconFor: () => "x",
  detect: () => Promise.resolve(null),
  runtimes: (stack) =>
    stack.runtimeVersion === null
      ? []
      : [{ label: `Runtime ${stack.runtimeVersion}`, supportEnds: stack.runtimeVersion }],
  runCommands: () => ({ unsupported: "none" }),
  dependencyCheck: (stack) =>
    stack.packageManager === "other"
      ? { unsupported: "Other projects can't be checked yet." }
      : {
          tool: "test",
          program: "test",
          commands: ["a", "b"],
          registry: "a registry",
          read: () => ({ ok: true, outdated: [], vulnerable: [] }),
        },
};

const ok = (outdated: number, severities: string[] = []): DependencyReport => ({
  ok: true,
  outdated: Array.from({ length: outdated }, (_, i) => ({
    name: `p${String(i)}`,
    current: "1.0.0",
    wanted: "1.0.0",
    latest: "2.0.0",
    dev: false,
    major: true,
  })),
  vulnerable: severities.map((severity, i) => ({
    name: `v${String(i)}`,
    version: null,
    severity: severity === "high" ? "high" : severity === "critical" ? "critical" : "low",
    direct: true,
    advisories: [],
  })),
});

const check = (
  projectId: string,
  report: DependencyReport,
  checkedAt = "2026-12-04T10:00:00.000Z",
  root = "",
): StoredCheck => ({
  projectId,
  root,
  stack: "node",
  checkedAt,
  report,
});

describe("runtimeState", () => {
  it("is ended, ending within 180 days, supported or unknown", () => {
    expect(runtimeState("2025-04-30", NOW)).toBe("ended");
    expect(runtimeState("2026-12-05", NOW)).toBe("ended");
    expect(runtimeState("2027-04-30", NOW)).toBe("ending");
    expect(runtimeState("2028-04-30", NOW)).toBe("supported");
    expect(runtimeState(null, NOW)).toBe("unknown");
    expect(runtimeState("soon", NOW)).toBe("unknown");
  });
});

describe("worstSeverity", () => {
  it("is the worst one, or null", () => {
    expect(worstSeverity(["low", "critical", "moderate"])).toBe("critical");
    expect(worstSeverity(["unknown"])).toBe("unknown");
    expect(worstSeverity([])).toBeNull();
  });
});

describe("dependencyRows", () => {
  const scannedAt = "2026-12-01T00:00:00.000Z";
  const app = makeProject("app", {
    scannedAt,
    stacks: [makeStack({ runtimeVersion: "2025-04-30" })],
  });
  const other = makeProject("other", {
    scannedAt,
    stacks: [makeStack({ packageManager: "other" })],
  });
  const two = makeProject("two", {
    scannedAt,
    stacks: [makeStack({ root: "" }), makeStack({ root: "web", runtimeVersion: "2027-01-01" })],
  });
  const rows = (checks: StoredCheck[], projects = [app, other, two]) =>
    dependencyRows(projects, checks, NOW, [provider]);

  it("leaves out missing, archived and stackless projects", () => {
    const missing = makeProject("missing", { missing: true, stacks: [makeStack()] });
    const archived = makeProject("archived", {
      stacks: [makeStack()],
      archive: { kind: "marked", zipPath: null, archivedAt: scannedAt },
    });
    const none = makeProject("none", { stacks: [] });
    expect(rows([], [missing, archived, none, app]).map((row) => row.project.name)).toEqual([
      "app",
    ]);
  });

  it("has the runtimes, and says why a project can't be checked", () => {
    const [first, second] = rows([]);
    expect(first?.runtimes).toEqual([
      { label: "Runtime 2025-04-30", supportEnds: "2025-04-30", state: "ended" },
    ]);
    expect(first).toMatchObject({ checkable: true, checkedAt: null, outdated: null });
    expect(second).toMatchObject({ checkable: false, checkedAt: null });
    expect(second?.stacks[0]?.unsupported).toBe("Other projects can't be checked yet.");
  });

  it("adds up every stack, and counts only when each one was checked", () => {
    const partly = rows([check("two", ok(2, ["high"]))])[2];
    expect(partly).toMatchObject({ outdated: null, vulnerable: null, worst: "high", failed: 0 });

    const both = rows([
      check("two", ok(2, ["high"]), "2026-12-04T10:00:00.000Z"),
      check("two", ok(1, ["critical", "low"]), "2026-12-03T10:00:00.000Z", "web"),
    ])[2];
    expect(both).toMatchObject({
      outdated: 3,
      vulnerable: 3,
      worst: "critical",
      checkedAt: "2026-12-03T10:00:00.000Z",
      old: false,
    });
  });

  it("counts a failed check and leaves the counts empty", () => {
    const failed = rows([check("app", { ok: false, message: "No lockfile.", detail: null })])[0];
    expect(failed).toMatchObject({ failed: 1, outdated: null, vulnerable: null, worst: null });
  });

  it("calls a check old after 7 days or before the last scan", () => {
    expect(rows([check("app", ok(0), "2026-11-27T10:00:00.000Z")])[0]?.old).toBe(true);
    expect(rows([check("app", ok(0), "2026-11-30T10:00:00.000Z")])[0]?.old).toBe(true);
    expect(rows([check("app", ok(0), "2026-12-02T10:00:00.000Z")])[0]?.old).toBe(false);
  });

  it("ignores a check of a stack that can't be checked, or of another project", () => {
    const [first, second] = rows([check("other", ok(5)), check("gone", ok(5))]);
    expect(first?.checkedAt).toBeNull();
    expect(second?.checkedAt).toBeNull();
  });
});

describe("viewDependencyRows", () => {
  const make = (name: string, runtime: string | null) =>
    makeProject(name, { stacks: [makeStack({ runtimeVersion: runtime })] });
  const projects = [make("bravo", null), make("alpha", "2025-01-01"), make("charlie", null)];
  const all = dependencyRows(
    projects,
    [
      check("bravo", ok(3, ["low"]), "2026-12-04T10:00:00.000Z"),
      check("charlie", ok(0), "2026-12-05T09:00:00.000Z"),
    ],
    NOW,
    [provider],
  );
  const names = (view: Partial<typeof DEFAULT_DEPENDENCY_VIEW>) =>
    viewDependencyRows(all, { ...DEFAULT_DEPENDENCY_VIEW, ...view }).map((row) => row.project.name);

  it("sorts by name, then by counts and when, with unchecked ones last", () => {
    expect(names({})).toEqual(["alpha", "bravo", "charlie"]);
    expect(names({ descending: true })).toEqual(["charlie", "bravo", "alpha"]);
    expect(names({ sort: "outdated", descending: true })).toEqual(["bravo", "charlie", "alpha"]);
    expect(names({ sort: "outdated" })).toEqual(["charlie", "bravo", "alpha"]);
    expect(names({ sort: "checked", descending: true })).toEqual(["charlie", "bravo", "alpha"]);
  });

  it("filters and searches", () => {
    expect(names({ show: "findings" })).toEqual(["alpha", "bravo"]);
    expect(names({ show: "unchecked" })).toEqual(["alpha"]);
    expect(names({ show: "runtime" })).toEqual(["alpha"]);
    expect(names({ query: "CHAR" })).toEqual(["charlie"]);
  });
});
