import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import type { ProjectDraft } from "@/core/types";
import { makeStack } from "@/test/factories";
import { createTestDb } from "@/test/memoryDb";
import type { SqlClient } from "./client";
import {
  applyRescan,
  importProjects,
  listProjectNames,
  listProjects,
  moveProjects,
  removeProjects,
} from "./projects";
import { getSetting, setSetting, settingKeys } from "./settings";
import {
  createWorkspace,
  deleteWorkspace,
  ensureDefaultWorkspace,
  listWorkspaces,
  reorderWorkspaces,
  updateWorkspace,
} from "./workspaces";

const NOW = "2026-02-01T10:00:00.000Z";

const draft = (name: string): ProjectDraft => ({
  rootId: "r",
  path: `/r/${name}`,
  name,
  description: "",
  stacks: [makeStack()],
  primaryStack: "node",
  hasGit: false,
  dirModifiedAt: null,
  artifacts: [],
  detectionErrors: [],
});

let db: SqlClient;
let work: string;
let home: string;

beforeEach(async () => {
  db = await createTestDb();
  work = (await createWorkspace(db, { name: "Work", color: "blue" }, NOW)).id;
  home = (await createWorkspace(db, { name: "Home", color: "green" }, NOW)).id;
});

async function importInto(workspaceId: string, ...names: string[]): Promise<void> {
  await importProjects(
    db,
    names.map((name) => ({ draft: draft(name), workspaceId })),
    NOW,
  );
}

async function idsByName(): Promise<Record<string, string>> {
  return Object.fromEntries((await listProjects(db)).map((p) => [p.name, p.id]));
}

describe("workspace changes", () => {
  it("doesn't recreate Personal once any workspace exists", async () => {
    expect((await ensureDefaultWorkspace(db, NOW)).id).toBe(work);
    expect((await listWorkspaces(db)).map((w) => w.name)).toEqual(["Work", "Home"]);
  });

  it("renames and recolors, keeping names unique", async () => {
    await updateWorkspace(db, work, { name: " Clients ", color: "pink" });
    expect((await listWorkspaces(db))[0]).toMatchObject({ name: "Clients", color: "pink" });

    await updateWorkspace(db, work, { name: "CLIENTS", color: "pink" }); // own name, new case
    await expect(updateWorkspace(db, work, { name: "home", color: "pink" })).rejects.toThrow(
      /already exists/,
    );
    await expect(updateWorkspace(db, "gone", { name: "X", color: "red" })).rejects.toThrow(
      /no longer exists/,
    );
  });

  it("saves a new order", async () => {
    await reorderWorkspaces(db, [home, work]);
    expect((await listWorkspaces(db)).map((w) => w.id)).toEqual([home, work]);
  });
});

describe("deleteWorkspace", () => {
  it("moves every project to the target and loses none", async () => {
    await importInto(work, "a", "b");
    await importInto(home, "c");
    await setSetting(db, settingKeys.projectView(work), {});

    await deleteWorkspace(db, work, home);

    expect((await listWorkspaces(db)).map((w) => [w.id, w.projectCount])).toEqual([[home, 3]]);
    expect(await listProjectNames(db, home)).toEqual(["a", "b", "c"]);
    expect(await db.select("SELECT key FROM settings")).toEqual([]);
  });

  it.each([
    ["no target", () => null],
    ["a target that doesn't exist", () => "gone"],
    ["itself as the target", () => work],
  ])("refuses to delete a workspace with projects given %s", async (_label, target) => {
    await importInto(work, "a");
    await expect(deleteWorkspace(db, work, target())).rejects.toThrow();
    expect(await listWorkspaces(db)).toHaveLength(2);
    expect(await listProjectNames(db, work)).toEqual(["a"]);
  });

  it("deletes an empty workspace without a target", async () => {
    await deleteWorkspace(db, work, null);
    expect((await listWorkspaces(db)).map((w) => w.id)).toEqual([home]);
  });
});

describe("moving and removing projects", () => {
  it("moves only the given projects, to a workspace that exists", async () => {
    await importInto(work, "a", "b");
    const ids = await idsByName();

    expect(await moveProjects(db, [ids["a"] ?? ""], home)).toBe(1);
    expect(await listProjectNames(db, home)).toEqual(["a"]);
    await expect(moveProjects(db, [ids["b"] ?? ""], "gone")).rejects.toThrow(/no longer exist/);
    expect(await listProjectNames(db, work)).toEqual(["b"]);
  });

  it("removes projects with their stacks and tags", async () => {
    await importInto(work, "a", "b");
    const ids = await idsByName();
    const a = ids["a"] ?? "";
    await db.execute("INSERT INTO project_tags (project_id, tag) VALUES ($1, $2)", [a, "x"]);

    expect(await removeProjects(db, [a])).toBe(1);
    expect((await listProjects(db)).map((p) => p.name)).toEqual(["b"]);
    expect(await db.select("SELECT * FROM project_tags")).toEqual([]);
    expect(await db.select("SELECT DISTINCT project_id FROM project_stacks")).toEqual([
      { project_id: ids["b"] },
    ]);
  });

  it("handles more ids than fit in one statement", async () => {
    const names = Array.from({ length: 1_100 }, (_, i) => `p${String(i)}`);
    await importInto(work, ...names);
    const ids = (await listProjects(db)).map((p) => p.id);
    expect(await moveProjects(db, ids, home)).toBe(1_100);
    expect(await removeProjects(db, ids)).toBe(1_100);
  });

  it("enforces foreign keys like the real database", async () => {
    await importInto(work, "a");
    await expect(db.execute("DELETE FROM projects")).rejects.toThrow(/FOREIGN KEY/i);
  });
});

describe("overlapping writes", () => {
  it("keeps an import and a rescan of the same projects apart", async () => {
    // Yields between statements, like real IPC calls.
    const slow: SqlClient = {
      execute: async (sql, params) => {
        await Promise.resolve();
        return db.execute(sql, params);
      },
      select: (sql, params) => db.select(sql, params),
    };
    await importInto(work, "a", "b");
    const drafts = [draft("a"), draft("b"), draft("c")];

    await Promise.all([
      applyRescan(slow, drafts, ["r"], NOW),
      importProjects(slow, [{ draft: draft("c"), workspaceId: work }], NOW),
      applyRescan(slow, drafts, ["r"], NOW),
    ]);

    const projects = await listProjects(db);
    expect(projects.map((p) => [p.name, p.stacks.length, p.missing])).toEqual([
      ["a", 1, false],
      ["b", 1, false],
      ["c", 1, false],
    ]);
  });

  it("keeps working after a failed write", async () => {
    await expect(moveProjects(db, ["gone"], home)).rejects.toThrow();
    expect(await removeProjects(db, [])).toBe(0);
  });
});

describe("settings", () => {
  const schema = z.object({ size: z.number() });

  it("stores, replaces and reads JSON values", async () => {
    expect(await getSetting(db, "k", schema, { size: 1 })).toEqual({ size: 1 });
    await setSetting(db, "k", { size: 2 });
    await setSetting(db, "k", { size: 3 });
    expect(await getSetting(db, "k", schema, { size: 1 })).toEqual({ size: 3 });
  });

  it("falls back on damaged or outdated values", async () => {
    await setSetting(db, "k", { size: "big" });
    expect(await getSetting(db, "k", schema, { size: 1 })).toEqual({ size: 1 });
    await db.execute("UPDATE settings SET value = 'not json'");
    expect(await getSetting(db, "k", schema, { size: 1 })).toEqual({ size: 1 });
  });
});
