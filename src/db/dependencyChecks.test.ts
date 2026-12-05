import { beforeEach, describe, expect, it } from "vitest";
import type { StoredCheck } from "@/core/health/dependencies";
import type { DependencyReport } from "@/core/providers/types";
import { makeDraft, makeStack } from "@/test/factories";
import { createTestDb } from "@/test/memoryDb";
import type { SqlClient } from "./client";
import { listDependencyChecks, saveDependencyCheck } from "./dependencyChecks";
import { importProjects, listProjects, removeProjects } from "./projects";
import { resetAllData } from "./reset";
import { syncScanRoots } from "./scanRoots";
import { createWorkspace } from "./workspaces";

const NOW = "2026-12-05T10:00:00.000Z";

describe("dependency checks", () => {
  let db: SqlClient;
  let ids: Record<string, string>;
  const stored = (projectId: string, report: StoredCheck["report"], root = ""): StoredCheck => ({
    projectId,
    root,
    stack: "node",
    checkedAt: NOW,
    report,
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

  it("stores the last check of each stack, and replaces it", async () => {
    const one = ids["one"] ?? "";
    const failed: DependencyReport = { ok: false, message: "No lockfile.", detail: null };
    await saveDependencyCheck(db, stored(one, failed));
    await saveDependencyCheck(db, stored(one, failed, "web"));
    const passed: DependencyReport = {
      ok: true,
      outdated: [
        { name: "a", current: null, wanted: "1.0.0", latest: "2.0.0", dev: true, major: true },
      ],
      vulnerable: [
        {
          name: "b",
          version: "1.0.0",
          severity: "high",
          direct: false,
          advisories: [{ title: "Bad", url: null }],
        },
      ],
    };
    await saveDependencyCheck(db, stored(one, passed));
    const checks = await listDependencyChecks(db);
    expect(checks).toHaveLength(2);
    expect(checks.find((c) => c.root === "")?.report).toEqual(passed);
  });

  it("skips a project that is gone, and leaves out a report it can't read", async () => {
    await saveDependencyCheck(db, stored("gone", { ok: true, outdated: [], vulnerable: [] }));
    await db.execute(
      "INSERT INTO dependency_checks (project_id, root, stack, checked_at, report) VALUES ($1, '', 'node', $2, 'nonsense')",
      [ids["two"] ?? "", NOW],
    );
    expect(await listDependencyChecks(db)).toEqual([]);
  });

  it("is deleted with its project and by Reset all data", async () => {
    const report: DependencyReport = { ok: true, outdated: [], vulnerable: [] };
    await saveDependencyCheck(db, stored(ids["one"] ?? "", report));
    await saveDependencyCheck(db, stored(ids["two"] ?? "", report));
    await removeProjects(db, [ids["one"] ?? ""]);
    expect((await listDependencyChecks(db)).map((c) => c.projectId)).toEqual([ids["two"]]);
    await resetAllData(db, () => Promise.resolve());
    expect(await listDependencyChecks(db)).toEqual([]);
  });

  it("keeps a stack's runtime version", async () => {
    const work = (await createWorkspace(db, { name: "More", color: "red" }, NOW)).id;
    const draft = makeDraft("three", { stacks: [makeStack({ runtimeVersion: ">=20" })] });
    await importProjects(db, [{ draft, workspaceId: work }], NOW);
    const three = (await listProjects(db)).find((p) => p.name === "three");
    expect(three?.stacks.map((stack) => stack.runtimeVersion)).toEqual([">=20"]);
  });
});
