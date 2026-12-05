import { beforeEach, describe, expect, it } from "vitest";
import type { StoredRun } from "@/core/health/runs";
import { makeDraft } from "@/test/factories";
import { createTestDb } from "@/test/memoryDb";
import type { SqlClient } from "./client";
import { listProjectRuns, saveProjectRun } from "./projectRuns";
import { importProjects, listProjects, removeProjects } from "./projects";
import { resetAllData } from "./reset";
import { syncScanRoots } from "./scanRoots";
import { createWorkspace } from "./workspaces";

const NOW = "2026-12-05T10:00:00.000Z";

describe("project runs", () => {
  let db: SqlClient;
  let ids: Record<string, string>;
  const stored = (projectId: string, overrides: Partial<StoredRun> = {}): StoredRun => ({
    projectId,
    root: "",
    stack: "node",
    kind: "build",
    commandLine: "npm run build",
    startedAt: NOW,
    durationMs: 1200,
    outcome: "passed",
    exitCode: 0,
    output: ["built"],
    ...overrides,
  });

  beforeEach(async () => {
    db = await createTestDb();
    await syncScanRoots(db, () => Promise.resolve([{ id: "r", path: "/r" }]), NOW);
    const work = (await createWorkspace(db, { name: "Work", color: "blue" }, NOW)).id;
    await importProjects(
      db,
      ["one", "two"].map((name) => ({ draft: makeDraft(name), workspaceId: work })),
      NOW,
    );
    ids = Object.fromEntries((await listProjects(db)).map((p) => [p.name, p.id]));
  });

  it("keeps the last build and the last test of each stack", async () => {
    const one = ids["one"] ?? "";
    await saveProjectRun(db, stored(one));
    await saveProjectRun(db, stored(one, { kind: "test", outcome: "failed", exitCode: 1 }));
    await saveProjectRun(
      db,
      stored(one, { outcome: "error", durationMs: null, exitCode: null, output: ["No npm."] }),
    );
    const runs = await listProjectRuns(db);
    expect(runs).toHaveLength(2);
    expect(runs.find((run) => run.kind === "build")).toEqual(
      stored(one, { outcome: "error", durationMs: null, exitCode: null, output: ["No npm."] }),
    );
    expect(runs.find((run) => run.kind === "test")?.exitCode).toBe(1);
  });

  it("skips projects that are gone, and goes with removed projects and a reset", async () => {
    await saveProjectRun(db, stored("no-such-project"));
    expect(await listProjectRuns(db)).toEqual([]);

    await saveProjectRun(db, stored(ids["one"] ?? ""));
    await saveProjectRun(db, stored(ids["two"] ?? ""));
    await removeProjects(db, [ids["one"] ?? ""]);
    expect((await listProjectRuns(db)).map((run) => run.projectId)).toEqual([ids["two"]]);

    await resetAllData(db, () => Promise.resolve());
    expect(await listProjectRuns(db)).toEqual([]);
  });

  it("reads damaged output as none", async () => {
    await saveProjectRun(db, stored(ids["one"] ?? ""));
    await db.execute("UPDATE project_runs SET output = 'not json'");
    expect((await listProjectRuns(db))[0]?.output).toEqual([]);
  });
});
