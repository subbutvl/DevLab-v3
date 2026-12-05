import { beforeEach, describe, expect, it } from "vitest";
import { makeDraft } from "@/test/factories";
import { createTestDb } from "@/test/memoryDb";
import type { SqlClient } from "./client";
import { archiveProject, importProjects, listProjects, unarchiveProject } from "./projects";
import { syncScanRoots } from "./scanRoots";
import { createWorkspace } from "./workspaces";

const NOW = "2026-12-05T10:00:00.000Z";

describe("archiving projects", () => {
  let db: SqlClient;
  const byName = async (name: string) => {
    const found = (await listProjects(db)).find((p) => p.name === name);
    if (!found) throw new Error(`no project ${name}`);
    return found;
  };

  beforeEach(async () => {
    db = await createTestDb();
    await syncScanRoots(
      db,
      () =>
        Promise.resolve([
          { id: "r", path: "/r" },
          { id: "a", path: "/archive-root" },
        ]),
      NOW,
    );
    const work = (await createWorkspace(db, { name: "Work", color: "blue" }, NOW)).id;
    await importProjects(
      db,
      ["one", "two", "three"].map((name) => ({ draft: makeDraft(name), workspaceId: work })),
      NOW,
    );
  });

  it("starts with no project archived", async () => {
    expect((await listProjects(db)).map((p) => p.archive)).toEqual([null, null, null]);
  });

  it("marks, moves and zips, and only the mark is cleared again", async () => {
    const one = await byName("one");
    await archiveProject(db, one, { kind: "marked" }, NOW);
    expect((await byName("one")).archive).toEqual({
      kind: "marked",
      zipPath: null,
      archivedAt: NOW,
    });

    const two = await byName("two");
    await archiveProject(
      db,
      two,
      { kind: "moved", newPath: "/archive-root/old/two", rootId: "a" },
      NOW,
    );
    expect(await byName("two")).toMatchObject({
      path: "/archive-root/old/two",
      rootId: "a",
      missing: false,
      archive: { kind: "moved", zipPath: null },
    });

    const three = await byName("three");
    await archiveProject(db, three, { kind: "zipped", zipPath: "/archive-root/three.zip" }, NOW);
    // Its folder went to the trash.
    expect(await byName("three")).toMatchObject({
      path: "/r/three",
      missing: true,
      archive: { kind: "zipped", zipPath: "/archive-root/three.zip" },
    });

    await unarchiveProject(db, two.id);
    // The folder stays where it went.
    expect(await byName("two")).toMatchObject({
      path: "/archive-root/old/two",
      archive: null,
      missing: false,
    });

    // The zip stays a zip, so the folder is still gone.
    await unarchiveProject(db, three.id);
    expect(await byName("three")).toMatchObject({ path: "/r/three", archive: null, missing: true });
  });

  it("changes nothing if the project moved or was removed meanwhile", async () => {
    const one = await byName("one");
    await expect(
      archiveProject(db, { id: one.id, path: "/r/elsewhere" }, { kind: "marked" }, NOW),
    ).rejects.toThrow("removed or moved");
    await expect(
      archiveProject(db, { id: "gone", path: "/r/one" }, { kind: "marked" }, NOW),
    ).rejects.toThrow("removed or moved");
    expect((await byName("one")).archive).toBeNull();
  });
});
