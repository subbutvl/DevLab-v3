import { describe, expect, it } from "vitest";
import {
  commitProblem,
  findItem,
  groupChanges,
  itemAfterMove,
  pathsOf,
  type Change,
  type RepoChanges,
} from "./changes";
import { MAX_DIFF_LINES, newFileDiff, parseDiff } from "./diff";

const change = (path: string, extra: Partial<Change> = {}): Change => ({
  path,
  original: null,
  staged: null,
  unstaged: null,
  untracked: false,
  conflict: false,
  submodule: false,
  ...extra,
});

const items = (...changes: Change[]) => groupChanges(changes).flatMap((group) => group.items);

describe("groupChanges", () => {
  it("groups in order, sorts by path, and leaves out empty groups", () => {
    const groups = groupChanges([
      change("new10", { untracked: true }),
      change("new2", { untracked: true }),
      change("both", { staged: "modified", unstaged: "deleted" }),
      change("fight", { conflict: true }),
    ]);
    expect(groups.map(({ group, items: list }) => [group, list.map((i) => i.path)])).toEqual([
      ["conflicts", ["fight"]],
      ["staged", ["both"]],
      ["unstaged", ["both"]],
      ["untracked", ["new2", "new10"]],
    ]);
    expect(groupChanges([])).toEqual([]);
  });

  it("keeps the original only on the side that was renamed", () => {
    const [staged, unstaged] = items(
      change("new", { original: "old", staged: "renamed", unstaged: "modified" }),
    );
    expect(staged).toMatchObject({ kind: "renamed", original: "old" });
    expect(unstaged).toMatchObject({ kind: "modified", original: null });
  });
});

describe("pathsOf", () => {
  it("includes both names of a rename, but not the original of a copy", () => {
    const list = items(
      change("b", { original: "a", staged: "renamed" }),
      change("d", { original: "c", staged: "copied" }),
      change("e", { staged: "deleted" }),
    );
    expect(pathsOf(list)).toEqual(["b", "a", "d", "e"]);
  });

  it("never includes conflicts or nested repositories", () => {
    const list = items(
      change("fight", { conflict: true }),
      change("nested/", { untracked: true }),
      change("ok", { untracked: true }),
    );
    expect(pathsOf(list)).toEqual(["ok"]);
  });
});

describe("findItem", () => {
  it("follows a file to another group", () => {
    const list = items(change("a", { staged: "modified", unstaged: "modified" }));
    expect(findItem(list, { key: "unstaged:a", path: "a" })?.group).toBe("unstaged");
    expect(findItem(list, { key: "untracked:a", path: "a" })?.group).toBe("staged");
    expect(findItem(list, { key: "staged:b", path: "b" })).toBeNull();
    expect(findItem(list, null)).toBeNull();
  });
});

describe("itemAfterMove", () => {
  const before = items(
    ...["a", "b", "c"].map((path) => change(path, { unstaged: "modified" })),
    change("z", { untracked: true }),
  );
  const staged = (...paths: string[]) =>
    items(
      ...["a", "b", "c"].map((path) =>
        change(path, paths.includes(path) ? { staged: "modified" } : { unstaged: "modified" }),
      ),
      change("z", { untracked: true }),
    );

  it("goes to the next item of the group, or else to the previous one", () => {
    expect(itemAfterMove(before, staged("b"), "unstaged:b")?.key).toBe("unstaged:c");
    expect(itemAfterMove(before, staged("c"), "unstaged:c")?.key).toBe("unstaged:b");
    expect(itemAfterMove(before, staged("b", "c"), "unstaged:c")?.key).toBe("unstaged:a");
  });

  it("follows the last item of a group", () => {
    expect(itemAfterMove(before, staged("a", "b", "c"), "unstaged:c")?.key).toBe("staged:c");
    expect(itemAfterMove(before, staged("a"), "group:unstaged")).toBeNull();
    expect(itemAfterMove(before, [], "unstaged:a")).toBeNull();
  });
});

describe("commitProblem", () => {
  const info = (extra: Partial<RepoChanges>): RepoChanges => ({
    changes: [change("a", { staged: "added" })],
    total: 1,
    branch: "main",
    hasCommits: true,
    operation: null,
    identity: "Me <me@example.com>",
    trusted: true,
    ...extra,
  });

  it("says what is in the way", () => {
    expect(commitProblem(info({}))).toBeNull();
    expect(commitProblem(info({ changes: [] }))).toBe("Nothing is staged.");
    expect(commitProblem(info({ identity: null }))).toMatch(/name and email/);
    expect(commitProblem(info({ operation: "cherryPick" }))).toMatch(/^A cherry-pick is in/);
    const changes = [change("a", { staged: "added" }), change("b", { conflict: true })];
    expect(commitProblem(info({ changes }))).toMatch(/conflicts/);
  });
});

describe("parseDiff", () => {
  const draw = (text: string, cutOff = false) =>
    parseDiff(text, cutOff).lines.map(
      ({ type, text: content, before, after }) =>
        `${type} ${String(before ?? "-")} ${String(after ?? "-")} ${content}`,
    );

  it("numbers the lines of every hunk", () => {
    const diff = [
      "diff --git a/x b/x",
      "index 1..2 100644",
      "--- a/x",
      "+++ b/x",
      "@@ -1,3 +1,3 @@ function a() {",
      " one",
      "-two",
      "+TWO",
      " three",
      "@@ -10 +10,2 @@",
      " ten",
      "+eleven",
      "\\ No newline at end of file",
      "",
    ].join("\n");
    expect(draw(diff)).toEqual([
      "hunk - - @@ -1,3 +1,3 @@ function a() {",
      "context 1 1 one",
      "deleted 2 - two",
      "added - 2 TWO",
      "context 3 3 three",
      "hunk - - @@ -10 +10,2 @@",
      "context 10 10 ten",
      "added - 11 eleven",
      "note - - No newline at end of file",
    ]);
    expect(parseDiff(diff, false)).toMatchObject({ added: 2, deleted: 1, truncated: false });
  });

  it("doesn't take changed lines for headers", () => {
    const diff =
      "--- a/x\n+++ b/x\n@@ -1,3 +1,3 @@\n--- a/y\n+++ b/y\n-@@ -1 +1 @@\n+diff --git\n Binary files \n";
    expect(draw(diff)).toEqual([
      "hunk - - @@ -1,3 +1,3 @@",
      "deleted 1 - -- a/y",
      "added - 1 ++ b/y",
      "deleted 2 - @@ -1 +1 @@",
      "added - 2 diff --git",
      "context 3 3 Binary files ",
    ]);
    expect(parseDiff(diff, false).binary).toBe(false);
  });

  it("recognizes binary files, modes and renames", () => {
    const diff =
      "diff --git a/a b/b\nold mode 100644\nnew mode 100755\nrename from a\nrename to b\n" +
      "Binary files a/a and b/b differ\n";
    expect(parseDiff(diff, false).binary).toBe(true);
    expect(draw(diff)).toEqual([
      "note - - old mode 100644",
      "note - - new mode 100755",
      "note - - rename from a",
      "note - - rename to b",
    ]);
    expect(draw("")).toEqual([]);
  });

  it("handles Windows line endings and empty lines", () => {
    expect(draw("@@ -1,2 +1,2 @@\r\n \r\n-a\r\n+\r\n")).toEqual([
      "hunk - - @@ -1,2 +1,2 @@\r",
      "context 1 1 ",
      "deleted 2 - a",
      "added - 2 ",
    ]);
  });

  it("drops the last, partial line of a cut-off diff, and limits the lines", () => {
    expect(draw("@@ -0,0 +1,9 @@\n+one\n+tw", true)).toEqual([
      "hunk - - @@ -0,0 +1,9 @@",
      "added - 1 one",
    ]);
    const long = `@@ -0,0 +1,9000 @@\n${"+x\n".repeat(9_000)}`;
    const parsed = parseDiff(long, false);
    expect(parsed.lines).toHaveLength(MAX_DIFF_LINES);
    expect(parsed.truncated).toBe(true);
  });
});

describe("newFileDiff", () => {
  it("shows every line as added", () => {
    expect(newFileDiff("a\n\nb\n").lines.map((line) => [line.after, line.text])).toEqual([
      [1, "a"],
      [2, ""],
      [3, "b"],
    ]);
    expect(newFileDiff("a").lines.at(-1)?.type).toBe("note");
    expect(newFileDiff("").lines).toEqual([]);
    expect(newFileDiff("x\n".repeat(MAX_DIFF_LINES + 1))).toMatchObject({
      truncated: true,
      added: MAX_DIFF_LINES + 1,
    });
  });
});
