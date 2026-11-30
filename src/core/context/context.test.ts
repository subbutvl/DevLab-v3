import { describe, expect, it } from "vitest";
import { countTypes, filterContext, findContext, type ContextProject } from "./find";
import { CONTEXT_PATTERNS, ITEM_TYPES, mayContainKeys } from "./patterns";

const project = (name: string, path: string): ContextProject => ({ id: `id-${name}`, name, path });

const indexOf = (glob: string) => CONTEXT_PATTERNS.findIndex((pattern) => pattern.glob === glob);

const file = (path: string, glob: string) => ({
  path,
  pattern: indexOf(glob),
  sizeBytes: 1,
  modifiedAt: null,
});

describe("CONTEXT_PATTERNS", () => {
  it("only uses known types, once each, within the limits in Rust", () => {
    const globs = CONTEXT_PATTERNS.map((pattern) => pattern.glob);
    expect(new Set(globs).size).toBe(globs.length);
    expect(globs.length).toBeLessThanOrEqual(64);
    for (const { glob, maxDepth, type } of CONTEXT_PATTERNS) {
      expect(ITEM_TYPES).toContain(type);
      expect(maxDepth).toBeLessThanOrEqual(8);
      // Names that are looked for in every folder would be slow without a limit.
      if (glob.startsWith("**/")) expect(maxDepth, glob).toBe(3);
      expect(glob).not.toMatch(/\\|:|\.\.|^\/|\/$/);
    }
  });

  it("only hides MCP settings", () => {
    expect(ITEM_TYPES.filter(mayContainKeys)).toEqual(["mcp-config"]);
  });
});

describe("findContext", () => {
  it("collects, types and sorts the files of all projects", async () => {
    const projects = [project("web", "/code/web"), project("api", "/code/api")];
    const result = await findContext(projects, (path) =>
      Promise.resolve({
        files: [
          file("CLAUDE.md", "**/CLAUDE.md"),
          ...(path === "/code/api" ? [file(".mcp.json", ".mcp.json")] : []),
        ],
        incomplete: path === "/code/web",
      }),
    );
    expect(result.files.map((found) => [found.path, found.project.name, found.type])).toEqual([
      [".mcp.json", "api", "mcp-config"],
      ["CLAUDE.md", "api", "rules"],
      ["CLAUDE.md", "web", "rules"],
    ]);
    expect(new Set(result.files.map((found) => found.key)).size).toBe(3);
    expect(result.incomplete).toEqual(["web"]);
    expect(result.problems).toEqual([]);
  });

  it("goes on when a project can't be read", async () => {
    const projects = [project("gone", "/gone"), project("ok", "/ok")];
    const result = await findContext(projects, (path) =>
      path === "/gone"
        ? Promise.reject(new Error("The folder is gone."))
        : Promise.resolve({ files: [file("AGENTS.md", "**/AGENTS.md")], incomplete: false }),
    );
    expect(result.files).toHaveLength(1);
    expect(result.problems).toEqual([{ project: "gone", message: "The folder is gone." }]);
  });

  it("lists the files of a project inside another one only once", async () => {
    const outer = project("outer", "C:\\code\\Mono");
    const inner = project("inner", "c:\\code\\mono\\packages\\web");
    const similar = project("similar", "C:\\code\\Mono-old");
    const files = {
      [outer.path]: [
        file("CLAUDE.md", "**/CLAUDE.md"),
        file("Packages/Web/CLAUDE.md", "**/CLAUDE.md"),
        file("packages/web2/CLAUDE.md", "**/CLAUDE.md"),
      ],
    };
    const result = await findContext([outer, inner, similar], (path) =>
      Promise.resolve({
        files: files[path] ?? [file("CLAUDE.md", "**/CLAUDE.md")],
        incomplete: false,
      }),
    );
    expect(result.files.map((found) => `${found.project.name}: ${found.path}`)).toEqual([
      "inner: CLAUDE.md",
      "outer: CLAUDE.md",
      "similar: CLAUDE.md",
      "outer: packages/web2/CLAUDE.md",
    ]);
  });

  it("ignores patterns it doesn't know, and stops when cancelled", async () => {
    const unknown = { path: "x", pattern: 999, sizeBytes: 1, modifiedAt: null };
    const find = () => Promise.resolve({ files: [unknown], incomplete: false });
    expect((await findContext([project("a", "/a")], find)).files).toEqual([]);
    let calls = 0;
    const many = Array.from({ length: 50 }, (_, index) => {
      const name = String(index);
      return project(name, `/${name}`);
    });
    await findContext(
      many,
      () => {
        calls += 1;
        return find();
      },
      () => calls >= 10,
    );
    expect(calls).toBeLessThan(20);
  });
});

describe("filterContext and countTypes", () => {
  it("searches paths and projects, and filters by type", async () => {
    const projects = [project("shop", "/shop"), project("blog", "/blog")];
    const { files } = await findContext(projects, () =>
      Promise.resolve({
        files: [
          file("CLAUDE.md", "**/CLAUDE.md"),
          file(".claude/agents/review.md", ".claude/agents/**"),
        ],
        incomplete: false,
      }),
    );
    const search = (query: string, type: (typeof ITEM_TYPES)[number] | null = null) =>
      filterContext(files, { query, type }).map((found) => `${found.project.name}/${found.path}`);
    expect(search("")).toHaveLength(4);
    expect(search(" SHOP  review ")).toEqual(["shop/.claude/agents/review.md"]);
    expect(search("blog", "rules")).toEqual(["blog/CLAUDE.md"]);
    expect(search("nothing")).toEqual([]);
    expect([...countTypes(files)].sort()).toEqual([
      ["agent", 2],
      ["rules", 2],
    ]);
  });
});
