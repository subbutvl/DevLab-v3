import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, it } from "vitest";
import { AppError } from "./errors";
import { readTextFile, statPaths } from "./fs";
import { installMockIpc } from "./mock";
import { addRoot, listRoots, removeRoot } from "./roots";
import { scanRoots } from "./scan";

afterEach(() => {
  clearMocks();
});

describe("ipc wrappers", () => {
  it("passes arguments in camelCase and converts times to ISO", async () => {
    const calls: { cmd: string; args: unknown }[] = [];
    mockIPC((cmd, args) => {
      calls.push({ cmd, args });
      return {
        cancelled: false,
        candidates: [
          { rootId: "r", path: "/p", markersFound: [], hasGit: true, dirMtimeMs: 0 },
          { rootId: "r", path: "/q", markersFound: [], hasGit: false, dirMtimeMs: null },
        ],
      };
    });

    const result = await scanRoots({
      scanId: "s1",
      rootIds: ["r"],
      maxDepth: 4,
      markers: ["package.json"],
      skipDirs: ["node_modules"],
    });

    expect(calls[0]).toEqual({
      cmd: "scan_roots",
      args: {
        scanId: "s1",
        rootIds: ["r"],
        maxDepth: 4,
        markers: ["package.json"],
        skipDirs: ["node_modules"],
      },
    });
    expect(result.candidates[0]?.dirModifiedAt).toBe("1970-01-01T00:00:00.000Z");
    expect(result.candidates[1]?.dirModifiedAt).toBeNull();
  });

  it("turns a Rust error into an AppError", async () => {
    // Rust rejects with a plain { code, message, detail } object, not an Error.
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
    mockIPC(() => Promise.reject({ code: "NOT_ALLOWED", message: "Outside", detail: "/etc" }));

    const error: unknown = await readTextFile("/etc/passwd", 10).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: "NOT_ALLOWED", message: "Outside", detail: "/etc" });
  });

  it("rejects responses that don't match the schema", async () => {
    mockIPC(() => [{ id: 1 }]);

    await expect(listRoots()).rejects.toMatchObject({ code: "UNKNOWN" });
  });
});

describe("mock backend", () => {
  it("adds, lists and removes roots", async () => {
    installMockIpc();
    const added = await addRoot();
    expect(added).not.toBeNull();
    expect((await listRoots()).map((root) => root.id)).toContain(added?.id);

    await removeRoot(added?.id ?? "");
    expect((await listRoots()).map((root) => root.id)).not.toContain(added?.id);
  });

  it("enforces the allowlist like Rust does", async () => {
    installMockIpc();
    await expect(readTextFile("/mock/projects/web-app/README.md", 100)).rejects.toMatchObject({
      code: "NOT_ALLOWED",
    });
    await addRoot(); // the first added root is /mock/projects
    await expect(readTextFile("/etc/passwd", 100)).rejects.toMatchObject({ code: "NOT_ALLOWED" });

    const readme = await readTextFile("/mock/projects/web-app/README.md", 100);
    expect(readme.content).toContain("# Web app");

    const [stat] = await statPaths(["/mock/projects/web-app/package.json"]);
    expect(stat).toMatchObject({ exists: true, isFile: true });
    expect(stat?.modifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});
