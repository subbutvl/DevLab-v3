import { describe, expect, it } from "vitest";
import { makeStack } from "@/test/factories";
import {
  buildFolderPaths,
  findByTyping,
  parentFolders,
  treeRows,
  type FileEntry,
  type FolderState,
  type TreeInput,
} from "./tree";

const file = (name: string, extra: Partial<FileEntry> = {}): FileEntry => ({
  name,
  kind: "file",
  ignored: false,
  ...extra,
});
const folder = (name: string, extra: Partial<FileEntry> = {}) =>
  file(name, { kind: "folder", ...extra });

const loaded = (...entries: FileEntry[]): FolderState => ({
  status: "loaded",
  listing: { entries, total: entries.length },
});

function rows(folders: Record<string, FolderState>, extra: Partial<TreeInput> = {}) {
  return treeRows({
    folders: new Map(Object.entries(folders)),
    open: new Set(),
    buildFolders: new Set(),
    showIgnored: false,
    ...extra,
  });
}

/** "src/" for folders, indented by level; notes in parentheses. */
const draw = (...args: Parameters<typeof rows>) =>
  rows(...args).map((row) => {
    const indent = " ".repeat(row.level - 1);
    if (row.type === "note") return `${indent}(${row.note})`;
    return `${indent}${row.name}${row.kind === "folder" ? "/" : ""}${row.dimmed ? "*" : ""}`;
  });

describe("treeRows", () => {
  it("shows folders first, then names in natural order", () => {
    const root = loaded(
      file("b10"),
      file("B2"),
      file("a"),
      folder("z"),
      file("l", { kind: "link" }),
    );
    expect(draw({ "": root })).toEqual(["z/", "a", "B2", "b10", "l"]);
  });

  it("shows what is in open folders, and only there", () => {
    const folders = {
      "": loaded(folder("src"), folder("docs"), file("a")),
      src: loaded(folder("ui"), file("main.ts")),
      "src/ui": loaded(file("x.ts")),
      docs: loaded(file("closed.md")),
    };
    expect(draw(folders, { open: new Set(["src", "src/ui"]) })).toEqual([
      "docs/",
      "src/",
      " ui/",
      "  x.ts",
      " main.ts",
      "a",
    ]);
    // An open folder inside a closed one stays hidden.
    expect(draw(folders, { open: new Set(["src/ui"]) })).toEqual(["docs/", "src/", "a"]);
  });

  it("hides ignored files and build folders, or dims them and what is inside", () => {
    const folders = {
      "": loaded(folder("dist"), folder("app"), file("debug.log", { ignored: true })),
      dist: loaded(file("out.js")),
      app: loaded(folder("dist")),
    };
    const extra = { buildFolders: new Set(["dist"]), open: new Set(["dist", "app"]) };
    // Only the build folder at that exact path.
    expect(draw(folders, extra)).toEqual(["app/", " dist/"]);
    expect(draw(folders, { ...extra, showIgnored: true })).toEqual([
      "app/",
      " dist/",
      "dist/*",
      " out.js*",
      "debug.log*",
    ]);
  });

  it("says when a folder is loading, failed, empty, hidden or too large", () => {
    expect(draw({})).toEqual(["(loading)"]);
    expect(rows({ "": { status: "error", message: "No access" } })[0]).toMatchObject({
      note: "error",
      text: "No access",
    });
    expect(draw({ "": loaded() })).toEqual(["(empty)"]);
    expect(draw({ "": loaded(file("a", { ignored: true })) })).toEqual(["(hidden)"]);
    const large: FolderState = {
      status: "loaded",
      listing: { entries: [file("a")], total: 5_000 },
    };
    expect(rows({ "": large })[1]).toMatchObject({
      note: "truncated",
      text: "Only the first 1 of 5000 are shown",
    });
  });

  it("numbers the entries that are shown, for screen readers", () => {
    const root = loaded(file("a"), file("b", { ignored: true }), file("c"));
    expect(rows({ "": root })).toMatchObject([
      { name: "a", position: 1, siblings: 2 },
      { name: "c", position: 2, siblings: 2 },
    ]);
  });
});

describe("buildFolderPaths", () => {
  it("looks below each stack's own folder", () => {
    const paths = buildFolderPaths([makeStack({ root: "web" }), makeStack()]);
    expect(paths.has("web/node_modules")).toBe(true);
    expect(paths.has("node_modules")).toBe(true);
    expect(paths.has("api/node_modules")).toBe(false);
  });
});

describe("parentFolders", () => {
  it("lists the folders above a path", () => {
    expect(parentFolders("a/b/c.txt")).toEqual(["a", "a/b"]);
    expect(parentFolders("c.txt")).toEqual([]);
  });
});

describe("findByTyping", () => {
  const list = rows({ "": loaded(file("apple"), file("Apricot"), file("banana")) });

  it("moves on with one letter and starts over at the end", () => {
    expect(findByTyping(list, 0, "a")).toBe(1);
    expect(findByTyping(list, 1, "a")).toBe(0);
    expect(findByTyping(list, 2, "b")).toBe(2);
  });

  it("narrows down with more letters, and can stay on the row", () => {
    expect(findByTyping(list, 1, "apr")).toBe(1);
    expect(findByTyping(list, 0, "apr")).toBe(1);
    expect(findByTyping(list, 0, "x")).toBeNull();
    expect(findByTyping([], 0, "a")).toBeNull();
  });
});
