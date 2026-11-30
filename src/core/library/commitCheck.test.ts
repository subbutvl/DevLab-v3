import { describe, expect, it, vi } from "vitest";
import type { Change, RepoChanges } from "../git/changes";
import { checkCommit, MAX_CHECKED_FILES } from "./commitCheck";

// Put together here, so that the repository has no complete fake secret.
const TOKEN = ["gh", "p_", "aB3dE5fG7hJ9kL2mN4pQ6rS8tV1wX3yZ5aB7"].join("");

const staged = (path: string, extra: Partial<Change> = {}): Change => ({
  path,
  original: null,
  staged: "modified",
  unstaged: null,
  untracked: false,
  conflict: false,
  submodule: false,
  ...extra,
});

const infoWith = (changes: Change[], total = changes.length): RepoChanges => ({
  changes,
  total,
  branch: "main",
  hasCommits: true,
  operation: null,
  identity: null,
  trusted: true,
});

function check(
  changes: Change[],
  diffs: Record<string, string> = {},
  { message = "Message", total = changes.length, truncated = false } = {},
) {
  const getDiff = vi.fn(({ path }: Change) =>
    Promise.resolve({ text: diffs[path] ?? "", truncated }),
  );
  const getChanges = () => Promise.resolve(infoWith(changes, total));
  return { result: checkCommit(message, { getChanges, getDiff }), getDiff };
}

describe("checkCommit", () => {
  it("finds secrets in added lines, with their line in the new file", async () => {
    const diff = `--- a/a.md\n+++ b/a.md\n@@ -1 +1,2 @@\n one\n+two\n@@ -10,2 +11,2 @@\n ten\n-old\n+${TOKEN}\n`;
    const { findings, unchecked } = await check([staged("a.md")], { "a.md": diff }).result;
    expect(findings).toMatchObject([{ path: "a.md", line: 12 }]);
    expect(JSON.stringify(findings)).not.toContain(TOKEN.slice(0, 12));
    expect(unchecked).toEqual([]);
  });

  it("ignores removed lines, deleted files and what isn't staged", async () => {
    const { result, getDiff } = check(
      [
        staged("a.md"),
        staged("gone.md", { staged: "deleted" }),
        staged("later.md", { staged: null, unstaged: "modified" }),
        staged("new.md", { staged: null, untracked: true }),
      ],
      { "a.md": `@@ -1,2 +1 @@\n one\n-${TOKEN}\n` },
    );
    expect((await result).findings).toEqual([]);
    expect(getDiff).toHaveBeenCalledTimes(1);
  });

  it("checks the message", async () => {
    const { findings } = await check([], {}, { message: `Subject\n\n${TOKEN}` }).result;
    expect(findings).toMatchObject([{ path: null, line: 3 }]);
  });

  it("checks every line of a long diff", async () => {
    const lines = Array.from({ length: 7_000 }, (_, index) => `+line ${String(index)}`);
    const diff = `@@ -0,0 +1,7001 @@\n${lines.join("\n")}\n+${TOKEN}\n`;
    const { findings, unchecked } = await check([staged("a.md")], { "a.md": diff }).result;
    expect(findings).toMatchObject([{ line: 7_001 }]);
    expect(unchecked).toEqual([]);
  });

  it("says what it couldn't check", async () => {
    const binary = { "a.png": "Binary files a/a.png and b/a.png differ\n" };
    expect((await check([staged("a.png")], binary).result).unchecked).toEqual(["a.png"]);
    const cut = check([staged("a.md")], { "a.md": "@@ -0,0 +1 @@\n+x\n" }, { truncated: true });
    expect((await cut.result).unchecked).toEqual(["a.md"]);
    const module = check([staged("lib", { submodule: true })]);
    expect((await module.result).unchecked).toEqual(["lib"]);
    expect((await check([staged("a.md")], {}, { total: 9 }).result).unchecked).toHaveLength(1);

    const many = Array.from({ length: MAX_CHECKED_FILES + 2 }, (_, i) => staged(`${String(i)}.md`));
    const { result, getDiff } = check(many);
    expect((await result).unchecked).toHaveLength(2);
    expect(getDiff).toHaveBeenCalledTimes(MAX_CHECKED_FILES);
  });

  it("has another key if anything changes", async () => {
    const key = async (path: string, text: string, message = "Message") => {
      const diff = { [path]: `@@ -0,0 +1 @@\n+${text}\n` };
      return (await check([staged(path)], diff, { message }).result).key;
    };
    const first = await key("a.md", "x");
    expect(await key("a.md", "x")).toBe(first);
    expect(await key("a.md", "y")).not.toBe(first);
    expect(await key("b.md", "x")).not.toBe(first);
    expect(await key("a.md", "x", "Other")).not.toBe(first);
  });

  it("fails if a diff can't be read", async () => {
    const result = checkCommit("Message", {
      getChanges: () => Promise.resolve(infoWith([staged("a.md")])),
      getDiff: () => Promise.reject(new Error("can't be read")),
    });
    await expect(result).rejects.toThrow("can't be read");
  });
});
