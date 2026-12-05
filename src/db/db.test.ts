import initSqlJs from "sql.js";
import { beforeEach, describe, expect, it } from "vitest";
import type { ProjectDraft, StackInfo } from "@/core/types";
import { createSqlJsClient } from "@/lib/ipc/sqljs";
import { createTestDb } from "@/test/memoryDb";
import type { SqlClient } from "./client";
import { runMigrations } from "./migrate";
import { applyRescan, importProjects, listProjects } from "./projects";
import { detachScanRoot, listScanRoots, markScanned, syncScanRoots } from "./scanRoots";
import { createWorkspace, ensureDefaultWorkspace, listWorkspaces } from "./workspaces";

const NOW = "2026-02-01T10:00:00.000Z";

const stack = (overrides: Partial<StackInfo> = {}): StackInfo => ({
  stack: "node",
  root: "",
  framework: "React",
  language: "TypeScript",
  packageManager: "pnpm",
  manifestName: "app",
  manifestDescription: null,
  version: "1.0.0",
  targetFramework: null,
  runtimeVersion: null,
  monorepo: false,
  scripts: { dev: "vite" },
  dependencies: [{ name: "react", version: "19", dev: false }],
  ...overrides,
});

const draft = (path: string, overrides: Partial<ProjectDraft> = {}): ProjectDraft => ({
  rootId: "root-1",
  path,
  name: path.split("/").at(-1) ?? path,
  description: "",
  stacks: [stack()],
  primaryStack: "node",
  hasGit: true,
  dirModifiedAt: "2026-01-15T00:00:00.000Z",
  artifacts: [{ name: "node_modules", path: "node_modules", stack: "node" }],
  detectionErrors: [],
  activity: null,
  ...overrides,
});

/** Every folder that a scan didn't find is gone. */
const allGone = (paths: string[]) => Promise.resolve(paths.map(() => false));

let db: SqlClient;
beforeEach(async () => {
  db = await createTestDb();
});

describe("migrations", () => {
  it("applies each migration once", async () => {
    const SQL = await initSqlJs();
    const fresh = createSqlJsClient(new SQL.Database());
    expect(await runMigrations(fresh)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(await runMigrations(fresh)).toEqual([]);
  });

  it("rolls back a failing migration completely", async () => {
    const SQL = await initSqlJs();
    const fresh = createSqlJsClient(new SQL.Database());
    const broken = [{ version: 1, name: "broken", sql: "CREATE TABLE a (x); SELECT * FROM nope;" }];
    await expect(runMigrations(fresh, broken)).rejects.toThrow();
    expect(await fresh.select("SELECT name FROM sqlite_master WHERE name = 'a'")).toEqual([]);
    expect(await fresh.select("SELECT * FROM schema_migrations")).toEqual([]);
  });
});

describe("workspaces", () => {
  it("creates Personal once and keeps names unique ignoring case", async () => {
    const first = await ensureDefaultWorkspace(db, NOW);
    const again = await ensureDefaultWorkspace(db, NOW);
    expect(again.id).toBe(first.id);
    expect(first).toMatchObject({ name: "Personal", color: "slate", sortOrder: 0 });

    await expect(createWorkspace(db, { name: "personal", color: "blue" }, NOW)).rejects.toThrow(
      /already exists/,
    );
    const work = await createWorkspace(db, { name: "  Work  ", color: "blue" }, NOW);
    expect(work).toMatchObject({ name: "Work", sortOrder: 1 });
  });

  it("rejects empty and overlong names", async () => {
    await expect(createWorkspace(db, { name: " ", color: "red" }, NOW)).rejects.toThrow();
    await expect(
      createWorkspace(db, { name: "x".repeat(41), color: "red" }, NOW),
    ).rejects.toThrow();
  });
});

describe("scan roots", () => {
  it("follows Rust's allowlist", async () => {
    await syncScanRoots(
      db,
      () =>
        Promise.resolve([
          { id: "a", path: "/a" },
          { id: "b", path: "/b" },
        ]),
      NOW,
    );
    expect((await listScanRoots(db)).map((root) => [root.id, root.maxDepth])).toEqual([
      ["a", 4],
      ["b", 4],
    ]);

    await markScanned(db, ["a"], NOW);
    await syncScanRoots(db, () => Promise.resolve([{ id: "a", path: "/a" }]), NOW);
    const roots = await listScanRoots(db);
    expect(roots).toHaveLength(1);
    expect(roots[0]?.lastScannedAt).toBe(NOW);
  });

  it("keeps or removes a detached root's projects", async () => {
    const workspace = await ensureDefaultWorkspace(db, NOW);
    await syncScanRoots(db, () => Promise.resolve([{ id: "root-1", path: "/r" }]), NOW);
    await importProjects(db, [{ draft: draft("/r/a"), workspaceId: workspace.id }], NOW);

    await detachScanRoot(db, "root-1", { removeProjects: false });
    expect((await listProjects(db))[0]?.rootId).toBeNull();

    await importProjects(
      db,
      [{ draft: draft("/r/b", { rootId: "root-2" }), workspaceId: workspace.id }],
      NOW,
    );
    await detachScanRoot(db, "root-2", { removeProjects: true });
    expect((await listProjects(db)).map((p) => p.path)).toEqual(["/r/a"]);
    expect(
      await db.select(
        "SELECT * FROM project_stacks WHERE project_id NOT IN (SELECT id FROM projects)",
      ),
    ).toEqual([]);
  });
});

describe("projects", () => {
  it("imports drafts with their stacks and round-trips every field", async () => {
    const workspace = await ensureDefaultWorkspace(db, NOW);
    const count = await importProjects(
      db,
      [{ draft: draft("/r/app"), workspaceId: workspace.id }],
      NOW,
    );
    expect(count).toBe(1);

    const [project] = await listProjects(db);
    expect(project).toMatchObject({
      path: "/r/app",
      name: "app",
      rootId: "root-1",
      workspaceId: workspace.id,
      primaryStack: "node",
      hasGit: true,
      isNew: true,
      missing: false,
      favorite: false,
      addedAt: NOW,
      artifacts: [{ name: "node_modules", path: "node_modules", stack: "node" }],
    });
    expect(project?.stacks).toEqual([stack()]);
  });

  it("keeps the NEW badge only on the latest import into a workspace", async () => {
    const workspace = await ensureDefaultWorkspace(db, NOW);
    await importProjects(db, [{ draft: draft("/r/old"), workspaceId: workspace.id }], NOW);
    await importProjects(db, [{ draft: draft("/r/new"), workspaceId: workspace.id }], NOW);
    const flags = Object.fromEntries((await listProjects(db)).map((p) => [p.name, p.isNew]));
    expect(flags).toEqual({ new: true, old: false });
  });

  it("skips paths that are already imported", async () => {
    const workspace = await ensureDefaultWorkspace(db, NOW);
    await importProjects(db, [{ draft: draft("/r/app"), workspaceId: workspace.id }], NOW);
    const count = await importProjects(
      db,
      [{ draft: draft("/r/app"), workspaceId: workspace.id }],
      NOW,
    );
    expect(count).toBe(0);
    expect(await listProjects(db)).toHaveLength(1);
  });

  it("rescans: updates known projects, marks missing ones, returns new ones", async () => {
    const workspace = await ensureDefaultWorkspace(db, NOW);
    await importProjects(
      db,
      [
        { draft: draft("/r/keep"), workspaceId: workspace.id },
        { draft: draft("/r/gone"), workspaceId: workspace.id },
        { draft: draft("/other/elsewhere", { rootId: "root-2" }), workspaceId: workspace.id },
      ],
      NOW,
    );

    const later = "2026-03-01T00:00:00.000Z";
    const result = await applyRescan(
      db,
      [
        draft("/r/keep", { description: "Updated", stacks: [stack({ framework: "Vue" })] }),
        draft("/r/fresh"),
      ],
      ["root-1"],
      later,
      allGone,
    );

    expect(result.updated).toBe(1);
    expect(result.missing).toBe(1);
    expect(result.newDrafts.map((d) => d.path)).toEqual(["/r/fresh"]);

    const byName = Object.fromEntries((await listProjects(db)).map((p) => [p.name, p]));
    expect(byName["keep"]).toMatchObject({
      description: "Updated",
      missing: false,
      scannedAt: later,
    });
    expect(byName["keep"]?.stacks[0]?.framework).toBe("Vue");
    expect(byName["gone"]?.missing).toBe(true);
    expect(byName["elsewhere"]?.missing).toBe(false); // root-2 wasn't scanned
    expect(byName["fresh"]).toBeUndefined(); // never imported without review
  });

  it("doesn't call a project missing while its folder exists", async () => {
    const workspace = await ensureDefaultWorkspace(db, NOW);
    const items = ["/r/too-deep", "/r/gone", "/r/found"].map((path) => ({
      draft: draft(path),
      workspaceId: workspace.id,
    }));
    await importProjects(db, items, NOW);

    const checked: string[][] = [];
    const result = await applyRescan(db, [draft("/r/found")], ["root-1"], NOW, (paths) => {
      checked.push([...paths].sort());
      return Promise.resolve(paths.map((path) => path === "/r/too-deep"));
    });

    expect(checked).toEqual([["/r/gone", "/r/too-deep"]]);
    expect(result.missing).toBe(1);
    const missing = (await listProjects(db)).filter((project) => project.missing);
    expect(missing.map((project) => project.path)).toEqual(["/r/gone"]);
  });

  it("counts projects per workspace and root", async () => {
    const workspace = await ensureDefaultWorkspace(db, NOW);
    await syncScanRoots(db, () => Promise.resolve([{ id: "root-1", path: "/r" }]), NOW);
    await importProjects(db, [{ draft: draft("/r/a"), workspaceId: workspace.id }], NOW);
    expect((await listWorkspaces(db))[0]?.projectCount).toBe(1);
    expect((await listScanRoots(db))[0]?.projectCount).toBe(1);
  });

  it("tolerates corrupt JSON columns", async () => {
    const workspace = await ensureDefaultWorkspace(db, NOW);
    await importProjects(db, [{ draft: draft("/r/a"), workspaceId: workspace.id }], NOW);
    await db.execute("UPDATE projects SET artifacts = 'not json'");
    expect((await listProjects(db))[0]?.artifacts).toEqual([]);
  });
});
