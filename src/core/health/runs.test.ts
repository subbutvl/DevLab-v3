import { describe, expect, it } from "vitest";
import type { StackProvider } from "@/core/providers/types";
import type { StackId } from "@/core/types";
import { makeProject, makeStack } from "@/test/factories";
import { lastLines, runRows, samePath, viewRunRows, type StoredRun } from "./runs";

/** Runs "node" stacks with scripts; anything else can't run. */
const provider = (id: StackId): StackProvider => ({
  id,
  displayName: id,
  priority: 1,
  markers: [],
  artifactDirs: [],
  iconFor: () => "x",
  detect: () => Promise.resolve(null),
  runtimes: () => [],
  dependencyCheck: () => ({ unsupported: "none" }),
  runCommands: (stack) =>
    id === "node" && Object.keys(stack.scripts).length > 0
      ? { tool: "test", kinds: ["build"] }
      : { unsupported: `${id} can't run.` },
});
const providers = [provider("node"), provider("tauri")];

const run = (projectId: string, overrides: Partial<StoredRun> = {}): StoredRun => ({
  projectId,
  root: "",
  stack: "node",
  kind: "build",
  commandLine: "test build",
  startedAt: "2026-12-05T10:00:00.000Z",
  durationMs: 1000,
  outcome: "passed",
  exitCode: 0,
  output: [],
  ...overrides,
});

describe("samePath", () => {
  it("ignores case, separators and a trailing slash", () => {
    expect(samePath("C:\\Code\\App\\", "c:/code/app", true)).toBe(true);
    expect(samePath("/code/app", "/code/app2", true)).toBe(false);
  });

  it("keeps the case where the file system does", () => {
    expect(samePath("/code/App", "/code/app", false)).toBe(false);
    expect(samePath("/code/app/", "/code/app", false)).toBe(true);
  });
});

describe("runRows", () => {
  it("uses the first stack that can run, with its last build and test", () => {
    const project = makeProject("app", {
      hasGit: true,
      stacks: [makeStack({ stack: "tauri" }), makeStack({ root: "web", scripts: { build: "x" } })],
    });
    const runs = [
      run("app", { root: "web" }),
      run("app", { root: "", outcome: "failed" }),
      run("app", { root: "web", kind: "test", outcome: "stopped" }),
    ];
    const [row] = runRows([project], runs, ["/CODE/app/"], true, providers);
    expect(row?.stack?.root).toBe("web");
    expect(row?.tool).toBe("test");
    expect(row?.kinds).toEqual(["build"]);
    expect(row?.unsupported).toBeNull();
    expect(row?.trusted).toBe(true);
    expect(row?.build?.outcome).toBe("passed");
    expect(row?.test?.outcome).toBe("stopped");
  });

  it("says why nothing can run, and trusts only git repositories on the list", () => {
    const rows = runRows(
      [
        makeProject("plain", { stacks: [makeStack({ stack: "tauri" })], hasGit: true }),
        makeProject("nogit", { stacks: [makeStack({ scripts: { build: "x" } })], hasGit: false }),
      ],
      [],
      ["/code/plain", "/code/nogit"],
      true,
      providers,
    );
    expect(rows.map((row) => [row.stack, row.unsupported, row.trusted])).toEqual([
      [null, "tauri can't run.", true],
      [expect.anything(), null, false],
    ]);
    expect(rows[0]?.build).toBeNull();
  });

  it("leaves out missing, archived and stackless projects", () => {
    const rows = runRows(
      [
        makeProject("gone", { missing: true }),
        makeProject("none", { stacks: [] }),
        makeProject("kept"),
      ],
      [],
      [],
      true,
      providers,
    );
    expect(rows.map((row) => row.project.name)).toEqual(["kept"]);
  });
});

describe("viewRunRows", () => {
  it("searches names and paths and sorts by name", () => {
    const rows = runRows(
      ["beta", "alpha", "gamma"].map((name) => makeProject(name)),
      [],
      [],
      true,
      providers,
    );
    expect(viewRunRows(rows, "").map((row) => row.project.name)).toEqual([
      "alpha",
      "beta",
      "gamma",
    ]);
    expect(viewRunRows(rows, "GAM").map((row) => row.project.name)).toEqual(["gamma"]);
  });
});

describe("lastLines", () => {
  it("keeps the last lines", () => {
    expect(lastLines(["a", "b", "c"], 2)).toEqual(["b", "c"]);
    expect(lastLines(["a"], 2)).toEqual(["a"]);
  });
});
