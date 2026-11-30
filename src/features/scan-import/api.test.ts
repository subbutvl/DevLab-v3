import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SqlClient } from "@/db/client";
import { importProjects, listProjects } from "@/db/projects";
import { listScanRoots } from "@/db/scanRoots";
import { ensureDefaultWorkspace } from "@/db/workspaces";
import type { AllowedRoot } from "@/lib/ipc/roots";
import { createTestDb } from "@/test/memoryDb";
import { fetchScanRoots, removeScanRoot } from "./api";

const NOW = "2026-02-01T10:00:00.000Z";
const root: AllowedRoot = { id: "root-1", path: "/code" };

/** Rust's allowlist, and the database the code under test gets. */
const backend = vi.hoisted(() => ({
  allowed: [] as { id: string; path: string }[],
  getDb: vi.fn<() => Promise<SqlClient>>(),
  afterRemove: vi.fn<() => Promise<void>>(),
}));

vi.mock("@/db", () => ({ getDb: backend.getDb }));
vi.mock("@/lib/ipc/roots", () => ({
  listRoots: () => Promise.resolve([...backend.allowed]),
  addRoot: vi.fn(),
  removeRoot: async (id: string) => {
    backend.allowed = backend.allowed.filter((item) => item.id !== id);
    await backend.afterRemove();
  },
}));

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

let db: SqlClient;
beforeEach(async () => {
  db = await createTestDb();
  backend.allowed = [];
  backend.getDb.mockReset().mockImplementation(() => Promise.resolve(db));
  backend.afterRemove.mockReset().mockResolvedValue();
});

describe("scan roots and Rust's allowlist", () => {
  it("a slow load with an old allowlist doesn't drop a folder added meanwhile", async () => {
    // The first load gets its database late, after the folder was added and saved.
    let openDb: () => void = () => undefined;
    backend.getDb.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          openDb = () => {
            resolve(db);
          };
        }),
    );
    const slow = fetchScanRoots();
    await settle();

    backend.allowed = [root];
    const fresh = fetchScanRoots();
    await settle();
    openDb();
    await Promise.all([slow, fresh]);

    expect((await listScanRoots(db)).map((item) => item.id)).toEqual(["root-1"]);
  });

  it("removes a folder's projects even if a load runs in the middle", async () => {
    backend.allowed = [root];
    await fetchScanRoots();
    const workspace = await ensureDefaultWorkspace(db, NOW);
    const draft = {
      rootId: root.id,
      path: "/code/app",
      name: "app",
      description: "",
      stacks: [],
      primaryStack: null,
      hasGit: false,
      dirModifiedAt: null,
      artifacts: [],
      detectionErrors: [],
      activity: null,
    };
    await importProjects(db, [{ draft, workspaceId: workspace.id }], NOW);

    // Rust has dropped the folder, but its projects haven't been removed yet.
    let load: Promise<unknown> = Promise.resolve();
    backend.afterRemove.mockImplementation(async () => {
      load = fetchScanRoots();
      await settle();
    });
    await removeScanRoot(root.id, true);
    await load;

    expect(await listProjects(db)).toEqual([]);
    expect(await listScanRoots(db)).toEqual([]);
  });
});
