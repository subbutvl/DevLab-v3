import { describe, expect, it } from "vitest";
import { findSet, previewCommands, previewTree, type StackSet } from "./preview";

const set = (...choices: string[]): StackSet => {
  return { choices, commands: [], files: null, changes: [], adds: [], copies: null };
};

describe("findSet", () => {
  const sets = [set("web"), set("web", "paint"), set("phone")];

  it("finds exactly these choices, in any order", () => {
    expect(findSet(sets, ["web"])).toBe(sets[0]);
    expect(findSet(sets, ["web", "paint"])).toBe(sets[1]);
    expect(findSet(sets, ["paint", "web"])).toBe(sets[1]);
  });

  it("finds nothing for other selections", () => {
    for (const selected of [
      [],
      ["paint"],
      ["phone", "paint"],
      ["web", "paint", "x"],
      ["web", "web"],
    ]) {
      expect(findSet(sets, selected), selected.join()).toBeNull();
    }
  });
});

describe("previewCommands", () => {
  it("puts the name into every part", () => {
    const commands = [
      ["tool", "install"],
      ["tool", "new", "{name}", "--id=com.example.{name}", "--title={name}-{name}"],
    ];
    expect(previewCommands({ ...set("web"), commands }, "my-app")).toEqual([
      ["tool", "install"],
      ["tool", "new", "my-app", "--id=com.example.my-app", "--title=my-app-my-app"],
    ]);
  });

  it("uses the name as plain text", () => {
    const commands = [["{name}"]];
    expect(previewCommands({ ...set("web"), commands }, "$&$1")).toEqual([["$&$1"]]);
  });
});

describe("previewTree", () => {
  const none = { adds: [], changes: [] };

  it("shows folders before files, each by name", () => {
    const rows = previewTree(["b.txt", "src/z.ts", "A.txt", "src/lib/x.ts", "docs/a.md"], none);
    expect(rows.map(({ path, depth, kind }) => `${String(depth)} ${kind} ${path}`)).toEqual([
      "0 folder docs",
      "1 file docs/a.md",
      "0 folder src",
      "1 folder src/lib",
      "2 file src/lib/x.ts",
      "1 file src/z.ts",
      "0 file A.txt",
      "0 file b.txt",
    ]);
    expect(rows[4]).toEqual({
      path: "src/lib/x.ts",
      name: "x.ts",
      depth: 2,
      kind: "file",
      by: null,
    });
  });

  it("shows what DevLab adds and changes", () => {
    const rows = previewTree(["package.json", "src/main.ts", "README.md"], {
      adds: ["LICENSE"],
      changes: ["package.json", "src/main.ts"],
    });
    expect(Object.fromEntries(rows.map(({ path, by }) => [path, by]))).toEqual({
      src: null,
      "src/main.ts": "changes",
      LICENSE: "adds",
      "package.json": "changes",
      "README.md": null,
    });
  });

  it("can show only what DevLab adds, and nothing twice", () => {
    expect(previewTree([], none)).toEqual([]);
    const rows = previewTree(["a/b.txt", "a/b.txt", "c.txt"], { adds: ["c.txt"], changes: [] });
    expect(rows.map(({ path }) => path)).toEqual(["a", "a/b.txt", "c.txt"]);
  });

  it("works with names that objects have too", () => {
    const rows = previewTree(["constructor/__proto__", "toString"], none);
    expect(rows.map(({ path }) => path)).toEqual([
      "constructor",
      "constructor/__proto__",
      "toString",
    ]);
  });
});
