import { describe, expect, it } from "vitest";
import type { StackProvider } from "../providers/types";
import type { ScanCandidate } from "../types";
import { detectProject, detectProjects, scanFilters, type ScanIO } from "./pipeline";

/** In-memory files keyed by absolute path; folders are keys ending in "/". */
function memoryIO(files: Record<string, string>): ScanIO & { reads: string[] } {
  const reads: string[] = [];
  return {
    reads,
    readText(path) {
      reads.push(path);
      return Promise.resolve(files[path] ?? null);
    },
    exists(paths) {
      return Promise.resolve(paths.map((path) => path in files || `${path}/` in files));
    },
  };
}

const candidate = (path: string, markersFound: string[] = []): ScanCandidate => ({
  rootId: "r",
  path,
  markersFound,
  hasGit: false,
  dirModifiedAt: null,
});

describe("detectProject", () => {
  it("lists artifact folders that exist, per stack root", async () => {
    const io = memoryIO({
      "/p/package.json": '{"name":"p"}',
      "/p/node_modules/": "",
      "/p/dist/": "",
    });
    const draft = await detectProject(candidate("/p", ["package.json"]), io);
    expect(draft.artifacts).toEqual([
      { name: "node_modules", path: "node_modules", stack: "node" },
      { name: "dist", path: "dist", stack: "node" },
    ]);
  });

  it("joins Windows paths with backslashes", async () => {
    const io = memoryIO({ "C:\\code\\app\\web\\package.json": '{"name":"web"}' });
    const draft = await detectProject(candidate("C:\\code\\app", ["web/package.json"]), io);
    expect(draft.name).toBe("app");
    expect(draft.stacks[0]?.root).toBe("web");
  });

  it("records a failing provider and still returns the project", async () => {
    const broken: StackProvider = {
      id: "dotnet",
      displayName: "Broken",
      priority: 99,
      markers: ["x"],
      artifactDirs: [],
      iconFor: () => "nodejs",
      detect: () => Promise.reject(new Error("parse failed")),
      runtimes: () => [],
      dependencyCheck: () => ({ unsupported: "none" }),
      runCommands: () => ({ unsupported: "none" }),
    };
    const draft = await detectProject(candidate("/p"), memoryIO({}), [broken]);
    expect(draft.stacks).toEqual([]);
    expect(draft.detectionErrors).toEqual([{ stack: "dotnet", message: "parse failed" }]);
  });

  it("prefers the README summary over the manifest description", async () => {
    const io = memoryIO({
      "/p/package.json": '{"description":"From manifest"}',
      "/p/README.md": "# P\n\nFrom readme.",
    });
    const draft = await detectProject(candidate("/p", ["package.json"]), io);
    expect(draft.description).toBe("From readme.");
  });

  it("reads each manifest once even when several checks need it", async () => {
    const io = memoryIO({ "/p/package.json": '{"workspaces":["a"]}' });
    await detectProject(candidate("/p", ["package.json"]), io);
    expect(io.reads.filter((path) => path === "/p/package.json")).toHaveLength(1);
  });
});

describe("detectProjects", () => {
  it("keeps input order and reports progress", async () => {
    const io = memoryIO({});
    const progress: number[] = [];
    const drafts = await detectProjects([candidate("/a"), candidate("/b"), candidate("/c")], io, {
      concurrency: 2,
      onProgress: (done) => progress.push(done),
    });
    expect(drafts.map((draft) => draft.name)).toEqual(["a", "b", "c"]);
    expect(progress).toEqual([1, 2, 3]);
  });
});

describe("scanFilters", () => {
  it("sends folder names only and merges extra skip folders", () => {
    const { skipDirs, markers } = scanFilters(undefined, ["vendor"]);
    expect(skipDirs).toContain("node_modules");
    expect(skipDirs).toContain("target");
    expect(skipDirs).toContain("vendor");
    expect(skipDirs.every((dir) => !dir.includes("/"))).toBe(true);
    expect(new Set(markers).size).toBe(markers.length);
  });
});
