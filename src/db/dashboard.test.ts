import initSqlJs from "sql.js";
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { makeDraft as draft, makeGit, makeStack } from "@/test/factories";
import { DEFAULT_PREFERENCES } from "@/core/preferences";
import { createSqlJsClient } from "@/lib/ipc/sqljs";
import { createTestDb } from "@/test/memoryDb";
import type { SqlClient } from "./client";
import {
  addProjectTag,
  applyRescan,
  importProjects,
  listProjectNames,
  listProjects,
  markProjectOpened,
  moveProjects,
  relocateProject,
  removeProjects,
  removeProjectTag,
  saveActivities,
  saveRefreshedProject,
  setProjectEditor,
  setProjectFlag,
  setProjectNotes,
} from "./projects";
import { MIGRATIONS } from "./migrations";
import { runMigrations } from "./migrate";
import { resetAllData } from "./reset";
import { saveProjectSizes } from "./projectSizes";
import { createStackPreset } from "./stackPresets";
import { setScanRootDepth, syncScanRoots, listScanRoots } from "./scanRoots";
import { getSetting, loadPreferences, savePreferences, setSetting, settingKeys } from "./settings";
import {
  createWorkspace,
  deleteWorkspace,
  ensureDefaultWorkspace,
  listWorkspaces,
  reorderWorkspaces,
  updateWorkspace,
} from "./workspaces";

const NOW = "2026-02-01T10:00:00.000Z";

const allGone = (paths: string[]) => Promise.resolve(paths.map(() => false));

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

describe("activity", () => {
  const activity = {
    hasGit: true,
    git: makeGit({ dirtyCount: 2, lastCommitAt: NOW }),
    gitError: null,
    lastActivityAt: NOW,
    activitySource: "git",
  } as const;

  it("is stored on import, and a rescan keeps it", async () => {
    await importProjects(db, [{ draft: draft("a", { activity }), workspaceId: work }], NOW);
    expect((await listProjects(db))[0]).toMatchObject(activity);

    await applyRescan(db, [draft("a", { hasGit: true })], ["r"], NOW, allGone);
    expect((await listProjects(db))[0]).toMatchObject(activity);
  });

  it("stores refresh results: read, missing and skipped", async () => {
    await importInto(work, "read", "gone", "skipped");
    const ids = await idsByName();
    const of = (name: string) => ({ id: ids[name] ?? "", path: `/r/${name}` });
    await saveActivities(db, [
      { kind: "read", project: of("read"), activity },
      { kind: "missing", project: of("gone") },
      { kind: "skipped", project: of("skipped"), error: "disk error" },
    ]);

    const byName = Object.fromEntries((await listProjects(db)).map((p) => [p.name, p]));
    expect(byName["read"]).toMatchObject({ ...activity, missing: false });
    expect(byName["gone"]).toMatchObject({ missing: true });
    expect(byName["skipped"]).toMatchObject({ missing: false, lastActivityAt: null });

    // The folder is back.
    await saveActivities(db, [{ kind: "read", project: of("gone"), activity }]);
    expect((await listProjects(db)).find((p) => p.name === "gone")?.missing).toBe(false);
  });

  it("updates detection and activity together, unless the project was removed", async () => {
    await importInto(work, "a");
    const id = (await idsByName())["a"] ?? "";
    const fresh = draft("a", { description: "New", stacks: [makeStack({ framework: "Vue" })] });

    await saveRefreshedProject(db, id, fresh, activity, NOW);
    const [project] = await listProjects(db);
    expect(project).toMatchObject({ ...activity, description: "New", workspaceId: work });
    expect(project?.stacks[0]?.framework).toBe("Vue");

    await removeProjects(db, [id]);
    await saveRefreshedProject(db, id, fresh, activity, NOW);
    expect(await listProjects(db)).toEqual([]);
  });

  it("ignores damaged git data", async () => {
    await importProjects(db, [{ draft: draft("a", { activity }), workspaceId: work }], NOW);
    await db.execute("UPDATE projects SET git = 'x', activity_source = 'y'");
    expect((await listProjects(db))[0]).toMatchObject({ git: null, activitySource: null });
  });

  it.each([1, 2, 3])("keeps existing projects when upgrading from version %i", async (version) => {
    const SQL = await initSqlJs();
    const old = createSqlJsClient(new SQL.Database());
    await runMigrations(old, MIGRATIONS.slice(0, version));
    await old.execute(`
      INSERT INTO workspaces VALUES ('w', 'Work', 'blue', 0, '${NOW}');
      INSERT INTO projects (id, path, workspace_id, name, notes, added_at, scanned_at)
        VALUES ('p', '/r/a', 'w', 'a', 'my notes', '${NOW}', '${NOW}');`);

    expect(await runMigrations(old)).toEqual([2, 3, 4, 5, 6, 7, 8, 9].slice(version - 1));
    expect(await listProjects(old)).toMatchObject([
      {
        id: "p",
        notes: "my notes",
        git: null,
        lastActivityAt: null,
        editorId: null,
        lastOpenedAt: null,
      },
    ]);
  });
});

describe("favorites, pins, tags, notes and last opened", () => {
  it("changes favorites and pins of several projects, and only those", async () => {
    await importInto(work, "a", "b", "c");
    const { a = "", b = "" } = await idsByName();
    await setProjectFlag(db, [a, b], "favorite", true);
    await setProjectFlag(db, [b], "pinned", true);
    await setProjectFlag(db, [a], "favorite", false);
    const flags = (await listProjects(db)).map((p) => [p.name, p.favorite, p.pinned]);
    expect(flags).toEqual([
      ["a", false, false],
      ["b", true, true],
      ["c", false, false],
    ]);
  });

  it("handles more projects than one statement can", async () => {
    const names = Array.from({ length: 501 }, (_, index) => `p${String(index)}`);
    await importInto(work, ...names);
    const ids = Object.values(await idsByName());
    await setProjectFlag(db, ids, "pinned", true);
    await addProjectTag(db, ids, "all");
    const projects = await listProjects(db);
    expect(projects.filter((p) => p.pinned && p.tags[0] === "all")).toHaveLength(501);
  });

  it("adds a tag once, whatever its case, and skips removed projects", async () => {
    await importInto(work, "a", "b");
    const { a = "", b = "" } = await idsByName();
    await addProjectTag(db, [a], "Work");
    await addProjectTag(db, [a, b, "gone"], "work");
    await addProjectTag(db, [a], "api");
    const tags = async () => (await listProjects(db)).map((p) => p.tags);
    expect(await tags()).toEqual([["api", "Work"], ["work"]]);

    await removeProjectTag(db, a, "WORK");
    expect(await tags()).toEqual([["api"], ["work"]]);
    expect(await removeProjects(db, [a])).toBe(1);
  });

  it("saves notes, and says so if the project was removed", async () => {
    await importInto(work, "a");
    const { a = "" } = await idsByName();
    await setProjectNotes(db, a, 'It\'s "quoted"; $1\n');
    expect((await listProjects(db))[0]?.notes).toBe('It\'s "quoted"; $1\n');
    await expect(setProjectNotes(db, "gone", "x")).rejects.toThrow(/removed/);
  });

  it("keeps them all after a rescan", async () => {
    await importInto(work, "a");
    const { a = "" } = await idsByName();
    await setProjectFlag(db, [a], "favorite", true);
    await setProjectFlag(db, [a], "pinned", true);
    await addProjectTag(db, [a], "x");
    await setProjectNotes(db, a, "n");
    await markProjectOpened(db, a, NOW);
    await applyRescan(db, [draft("a")], ["r"], NOW, allGone);
    expect(await listProjects(db)).toMatchObject([
      { favorite: true, pinned: true, tags: ["x"], notes: "n", lastOpenedAt: NOW },
    ]);
  });
});

describe("relocateProject", () => {
  const activity = {
    hasGit: true,
    git: makeGit(),
    gitError: null,
    lastActivityAt: NOW,
    activitySource: "git",
  } as const;

  it("moves a missing project and keeps its id and what the user added", async () => {
    await importInto(work, "a");
    const { a = "" } = await idsByName();
    await saveActivities(db, [{ kind: "missing", project: { id: a, path: "/r/a" } }]);
    await setProjectNotes(db, a, "n");
    await addProjectTag(db, [a], "x");

    const found = draft("renamed", { rootId: "r2", stacks: [makeStack({ framework: "Vue" })] });
    await relocateProject(db, a, found, activity, NOW);
    const projects = await listProjects(db);
    expect(projects).toMatchObject([
      { id: a, path: "/r/renamed", name: "renamed", rootId: "r2", missing: false, notes: "n" },
    ]);
    expect(projects[0]).toMatchObject({ ...activity, tags: ["x"], workspaceId: work });
    expect(projects[0]?.stacks.map((stack) => stack.framework)).toEqual(["Vue"]);
  });

  it("refuses another project's folder and a removed project, and changes nothing", async () => {
    await importInto(work, "a", "b");
    const { a = "" } = await idsByName();
    const before = await listProjects(db);
    await expect(relocateProject(db, a, draft("b"), activity, NOW)).rejects.toThrow(
      'That folder is already in DevLab, as "b".',
    );
    await expect(relocateProject(db, "gone", draft("c"), activity, NOW)).rejects.toThrow(/removed/);
    expect(await listProjects(db)).toEqual(before);
  });

  it("ignores results that were read from the old folder", async () => {
    await importInto(work, "a");
    const { a = "" } = await idsByName();
    await relocateProject(db, a, draft("new"), activity, NOW);
    const before = await listProjects(db);

    const old = { id: a, path: "/r/a" };
    await saveActivities(db, [
      { kind: "missing", project: old },
      { kind: "read", project: old, activity: { ...activity, lastActivityAt: null } },
    ]);
    await saveRefreshedProject(db, a, draft("a"), activity, NOW);
    expect(await listProjects(db)).toEqual(before);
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
      applyRescan(slow, drafts, ["r"], NOW, allGone),
      importProjects(slow, [{ draft: draft("c"), workspaceId: work }], NOW),
      applyRescan(slow, drafts, ["r"], NOW, allGone),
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

describe("preferences and project settings", () => {
  it("changes only the given preferences and refuses bad ignore patterns", async () => {
    await savePreferences(db, { dateFormat: "absolute" });
    await savePreferences(db, { ignorePatterns: ["old*"] });
    await expect(savePreferences(db, { ignorePatterns: ["*"] })).rejects.toThrow(/every folder/);
    expect(await loadPreferences(db)).toEqual({
      ...DEFAULT_PREFERENCES,
      dateFormat: "absolute",
      ignorePatterns: ["old*"],
    });
  });

  it("remembers a project's editor, also after a rescan", async () => {
    await importInto(work, "a");
    await setProjectEditor(db, (await idsByName())["a"] ?? "", "cursor");
    await applyRescan(db, [draft("a")], ["r"], NOW, allGone);
    expect((await listProjects(db))[0]?.editorId).toBe("cursor");
  });

  it("limits the scan depth, and keeps it when the folders are synced", async () => {
    const sync = () => syncScanRoots(db, () => Promise.resolve([{ id: "r", path: "/r" }]), NOW);
    await sync();
    await setScanRootDepth(db, "r", 8);
    await sync();
    expect((await listScanRoots(db))[0]?.maxDepth).toBe(8);
    for (const bad of [0, 9, 1.5, Number.NaN]) {
      await expect(setScanRootDepth(db, "r", bad)).rejects.toThrow(/1 to 8/);
    }
  });
});

describe("resetAllData", () => {
  it("empties every table but keeps the database usable", async () => {
    await importInto(work, "a");
    await savePreferences(db, { dateFormat: "absolute" });
    await syncScanRoots(db, () => Promise.resolve([{ id: "r", path: "/r" }]), NOW);
    const [project] = await listProjects(db);
    await db.execute("INSERT INTO project_tags (project_id, tag) VALUES ($1, 'x')", [
      project?.id ?? "",
    ]);

    // Every table has a row, so a table that the reset leaves out is found.
    await createStackPreset(db, { name: "Web", choices: ["react"] }, NOW);
    await saveProjectSizes(db, [
      {
        projectId: project?.id ?? "",
        totalBytes: 1,
        files: 1,
        artifacts: [],
        unreadable: 0,
        links: 0,
        truncated: false,
        measuredAt: NOW,
      },
    ]);

    let resetRust = 0;
    await resetAllData(db, () => {
      resetRust += 1;
      return Promise.resolve();
    });

    expect(resetRust).toBe(1);
    const tables = z
      .array(z.object({ name: z.string() }))
      .parse(await db.select("SELECT name FROM sqlite_master WHERE type = 'table'"))
      .map((row) => row.name)
      .filter((name) => !name.startsWith("sqlite_") && name !== "schema_migrations");
    expect(tables.length).toBeGreaterThanOrEqual(8);
    // Also fails if a new table isn't added to the reset.
    for (const table of tables) expect(await db.select(`SELECT * FROM ${table}`)).toEqual([]);

    expect(await runMigrations(db)).toEqual([]);
    await ensureDefaultWorkspace(db, NOW);
    expect((await listWorkspaces(db)).map((w) => w.name)).toEqual(["Personal"]);
  });

  it("changes nothing if the database can't be emptied", async () => {
    await importInto(work, "a");
    await db.execute(
      "CREATE TRIGGER stop BEFORE DELETE ON workspaces BEGIN SELECT RAISE(ABORT, 'no'); END",
    );
    let resetRust = 0;
    const reset = resetAllData(db, () => {
      resetRust += 1;
      return Promise.resolve();
    });
    await expect(reset).rejects.toThrow(/no/);
    expect(resetRust).toBe(0);
    expect(await listProjects(db)).toHaveLength(1);
  });
});
