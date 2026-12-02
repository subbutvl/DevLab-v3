import { beforeEach, describe, expect, it } from "vitest";
import type { ProjectSize } from "@/core/health/sizes";
import { makeDraft } from "@/test/factories";
import { createTestDb } from "@/test/memoryDb";
import type { SqlClient } from "./client";
import { importProjects, listProjects, removeProjects } from "./projects";
import { listProjectSizes, saveProjectSizes } from "./projectSizes";
import { detachScanRoot, syncScanRoots } from "./scanRoots";
import { createWorkspace } from "./workspaces";

const NOW = "2026-12-02T10:00:00.000Z";

const size = (projectId: string, totalBytes: number): ProjectSize => ({
  projectId,
  totalBytes,
  files: 3,
  artifacts: [{ path: "node_modules", bytes: totalBytes - 1 }],
  unreadable: 0,
  links: 1,
  truncated: false,
  measuredAt: NOW,
});

describe("project sizes", () => {
  let db: SqlClient;
  let ids: Record<string, string>;
  beforeEach(async () => {
    db = await createTestDb();
    await syncScanRoots(db, () => Promise.resolve([{ id: "r", path: "/r" }]), NOW);
    const work = (await createWorkspace(db, { name: "Work", color: "blue" }, NOW)).id;
    await importProjects(
      db,
      ["a", "b"].map((name) => ({ draft: makeDraft(name), workspaceId: work })),
      NOW,
    );
    ids = Object.fromEntries((await listProjects(db)).map((p) => [p.name, p.id]));
  });

  it("stores the last size of each project, and replaces it", async () => {
    const a = ids["a"] ?? "";
    await saveProjectSizes(db, [size(a, 100)]);
    await saveProjectSizes(db, [{ ...size(a, 200), truncated: true }]);
    expect(await listProjectSizes(db)).toEqual([{ ...size(a, 200), truncated: true }]);
  });

  it("skips a project that is gone, instead of failing", async () => {
    await saveProjectSizes(db, [size("gone", 5), size(ids["b"] ?? "", 7)]);
    expect((await listProjectSizes(db)).map((s) => s.totalBytes)).toEqual([7]);
  });

  it("goes away with its project and its scan root", async () => {
    await saveProjectSizes(db, [size(ids["a"] ?? "", 1), size(ids["b"] ?? "", 2)]);
    // Foreign keys are enforced, so this would fail if the size were left.
    expect(await removeProjects(db, [ids["a"] ?? ""])).toBe(1);
    expect(await listProjectSizes(db)).toHaveLength(1);
    await detachScanRoot(db, "r", { removeProjects: true });
    expect(await listProjectSizes(db)).toEqual([]);
  });

  it("reads damaged build folders as none", async () => {
    await saveProjectSizes(db, [size(ids["a"] ?? "", 1)]);
    await db.execute("UPDATE project_sizes SET artifacts = 'not json'");
    expect((await listProjectSizes(db))[0]?.artifacts).toEqual([]);
  });
});
