import { describe, expect, it } from "vitest";
import {
  compareContext,
  describeSkipped,
  MAX_COMPARED_BYTES,
  MAX_TOTAL_BYTES,
  versionLabel,
} from "./compare";
import type { ContextFile } from "./find";
import { compareLines } from "./lineDiff";
import type { ItemType } from "./patterns";
import {
  groupSimilar,
  lineSet,
  normalizeText,
  SIMILAR,
  similarity,
  type Membership,
} from "./similar";

/** The same numbers in every run. */
function createRandom(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor((state / 2_147_483_648) * below);
  };
}

const file = (name: string, type: ItemType = "rules", sizeBytes = 10): ContextFile => ({
  key: name,
  project: { id: "p", name: "p", path: "/p" },
  path: name,
  type,
  sizeBytes,
  modifiedAt: null,
});

const lines = (count: number, prefix = "line") =>
  Array.from({ length: count }, (_, index) => `${prefix} ${String(index)}`);

describe("normalizeText and similarity", () => {
  it("ignores differences that people don't see", () => {
    expect(normalizeText("\uFEFFa  \r\n\tb\t\rc\n\n\n")).toBe("a\n\tb\nc");
    expect(normalizeText("a\n\nb")).toBe("a\n\nb");
    expect([...lineSet("a\n\n  a\nb")]).toEqual(["a", "b"]);
  });

  it("is the lines in both, out of the lines in either", () => {
    expect(similarity(new Set("abcd"), new Set("abcde"))).toBe(0.8);
    expect(similarity(new Set("ab"), new Set("cd"))).toBe(0);
    expect(similarity(new Set(), new Set())).toBe(1);
  });
});

describe("groupSimilar", () => {
  /** Compares with every main set. */
  const slowly = (sets: readonly ReadonlySet<string>[]): Membership[] => {
    const mains: { own: number; set: ReadonlySet<string> }[] = [];
    return sets.map((set, own) => {
      let best: Membership | null = null;
      for (const main of mains) {
        const value = similarity(main.set, set);
        if (value >= SIMILAR && (best === null || value > best.similarity)) {
          best = { main: main.own, similarity: value };
        }
      }
      if (best === null) mains.push({ own, set });
      return best ?? { main: own, similarity: 1 };
    });
  };

  it("gives the same result as comparing with every main set", async () => {
    const random = createRandom(777);
    let joined = 0;
    for (let round = 0; round < 200; round += 1) {
      // Few different lines, so many sets are close to the limit.
      const all = lines(4 + random(18));
      const keep = 5 + random(5);
      const sets = Array.from({ length: 40 }, () => {
        const set = new Set(all.filter(() => random(10) < keep));
        return set.size === 0 ? new Set(["x"]) : set;
      });
      const result = await groupSimilar(sets);
      expect(result).toEqual(slowly(sets));
      joined += result.filter(({ main }, index) => main !== index).length;
    }
    expect(joined).toBeGreaterThan(1_000);
  });

  it("doesn't let small changes add up", async () => {
    const step = (from: number) => new Set(lines(30).slice(from, from + 20));
    // Each is similar to the one before, but the last one isn't similar to the first.
    const sets = [step(0), step(2), step(4)];
    expect(similarity(step(2), step(4))).toBeGreaterThan(SIMILAR);
    expect((await groupSimilar(sets)).map(({ main }) => main)).toEqual([0, 0, 2]);
  });

  it("is fast for many similar sets, and stops when asked", async () => {
    const sets = Array.from(
      { length: 2_000 },
      (_, index) => new Set([...lines(60), ...lines(1 + (index % 5), `own ${String(index)}`)]),
    );
    const start = performance.now();
    expect(new Set((await groupSimilar(sets)).map(({ main }) => main)).size).toBe(1);
    expect(performance.now() - start).toBeLessThan(1_000);

    let calls = 0;
    const stopped = groupSimilar(sets, () => {
      calls += 1;
      return calls > 10 ? Promise.reject(new Error("stopped")) : Promise.resolve();
    });
    await expect(stopped).rejects.toThrow("stopped");
  });
});

describe("compareContext", () => {
  const compare = (texts: Readonly<Record<string, string | null>>, files: ContextFile[]) =>
    compareContext(files, {
      read: ({ path }) =>
        path in texts ? Promise.resolve(texts[path] ?? null) : Promise.reject(new Error("gone")),
    });

  it("groups identical and similar files around the version with the most files", async () => {
    const main = lines(20).join("\n");
    const texts = {
      first: `${main}\nonly here`,
      copy1: main,
      copy2: `${main.replaceAll("\n", "\r\n")}  \r\n`,
      order: lines(20).reverse().join("\n"),
      near: lines(17).join("\n"),
      alone: "something else",
    };
    const files = Object.keys(texts).map((name) => file(name));
    const result = await compare(texts, files);
    expect(result.alone).toBe(1);
    expect(result.groups).toHaveLength(1);
    const [group] = result.groups;
    expect(group).toMatchObject({ key: "copy1", type: "rules", fileCount: 5 });
    const found = group?.versions.map((version, index) => [
      version.files.map(({ path }) => path).join(),
      versionLabel(version, index === 0, true),
    ]);
    expect(found).toEqual([
      ["copy1,copy2", "Main version"],
      ["order", "Other order"],
      ["first", "95% the same"],
      ["near", "85% the same"],
    ]);
    expect(describeSkipped(result.skipped)).toBeNull();
  });

  it("only groups files of the same type, the largest group first", async () => {
    const result = await compare({ a: "x", b: "x", c: "x", d: "x", e: "x" }, [
      file("a", "rules"),
      file("b", "prompt"),
      file("c", "prompt"),
      file("d", "prompt"),
      file("e", "rules"),
    ]);
    expect(result.groups.map(({ type, fileCount }) => [type, fileCount])).toEqual([
      ["prompt", 3],
      ["rules", 2],
    ]);
  });

  it("never reads MCP settings or large files, and counts what it skips", async () => {
    const read: string[] = [];
    const progress: string[] = [];
    const files = [
      file("keys", "mcp-config"),
      file("large", "rules", MAX_COMPARED_BYTES + 1),
      file("grown"),
      file("image"),
      file("empty"),
      file("gone"),
      file("ok"),
    ];
    const texts: Readonly<Record<string, string | null>> = {
      grown: "x".repeat(MAX_COMPARED_BYTES + 1),
      image: null,
      empty: " \n\n",
      ok: "text",
    };
    const result = await compareContext(files, {
      read: ({ path }) => {
        read.push(path);
        const text = texts[path];
        return text === undefined ? Promise.reject(new Error("gone")) : Promise.resolve(text);
      },
      onProgress: (done, total) => progress.push(`${String(done)}/${String(total)}`),
    });
    expect(read.sort()).toEqual(["empty", "gone", "grown", "image", "ok"]);
    expect(progress.at(-1)).toBe("5/5");
    expect(result).toEqual({
      groups: [],
      alone: 1,
      skipped: { keys: 1, large: 2, limit: 0, noText: 2, unreadable: 1 },
    });
    expect(describeSkipped(result.skipped)).toBe(
      "1 with MCP settings, which can contain keys, 2 over 256 KB, 2 empty or not text, 1 that couldn't be read",
    );
  });

  it("limits how much is read in total", async () => {
    const count = MAX_TOTAL_BYTES / MAX_COMPARED_BYTES + 3;
    const files = lines(count).map((name) => file(name, "rules", MAX_COMPARED_BYTES));
    let reads = 0;
    const result = await compareContext(files, {
      read: ({ path }) => {
        reads += 1;
        return Promise.resolve(path);
      },
    });
    expect(result.skipped.limit).toBe(3);
    expect(reads).toBe(count - 3);
  });

  it("stops when the checkpoint says so", async () => {
    let reads = 0;
    const stopped = compareContext(
      lines(100).map((name) => file(name)),
      {
        read: () => {
          reads += 1;
          return Promise.resolve("x");
        },
        checkpoint: () => (reads >= 20 ? Promise.reject(new Error("stopped")) : Promise.resolve()),
      },
    );
    await expect(stopped).rejects.toThrow("stopped");
    expect(reads).toBeLessThan(40);
  });
});

describe("versionLabel", () => {
  it("never says 100% for different texts", () => {
    const version = (value: number) => ({ files: [], similarity: value });
    expect(versionLabel(version(1), true, false)).toBe("Same as main");
    expect(versionLabel(version(0.9999), false, true)).toBe("99% the same");
    expect(versionLabel(version(0.8), false, true)).toBe("80% the same");
    expect(versionLabel(version(0.29 / 0.5 + 0.3), false, true)).toBe("88% the same");
  });
});

describe("compareLines", () => {
  /** The most lines that can stay. */
  const longestCommon = (a: readonly string[], b: readonly string[]): number => {
    let row = new Array<number>(b.length + 1).fill(0);
    for (const x of a) {
      const next = [0];
      for (const [index, y] of b.entries()) {
        const value =
          x === y ? (row[index] ?? 0) + 1 : Math.max(row[index + 1] ?? 0, next[index] ?? 0);
        next.push(value);
      }
      row = next;
    }
    return row.at(-1) ?? 0;
  };

  it("keeps both texts, in order, and as many lines in common as possible", () => {
    const random = createRandom(42);
    for (let round = 0; round < 3_000; round += 1) {
      const letters = 1 + random(5);
      const make = () => Array.from({ length: random(14) }, () => "abcde".charAt(random(letters)));
      const [a, b] = [make(), make()];
      const { rows, rough } = compareLines(a, b);
      const left = rows.flatMap((row) => (row.left ? [row.left] : []));
      const right = rows.flatMap((row) => (row.right ? [row.right] : []));
      expect(rough).toBe(false);
      expect(left).toEqual(a.map((text, index) => ({ line: index + 1, text })));
      expect(right).toEqual(b.map((text, index) => ({ line: index + 1, text })));
      const same = rows.filter((row) => row.same);
      expect(same.every((row) => row.left !== null && row.left.text === row.right?.text)).toBe(
        true,
      );
      expect(same).toHaveLength(longestCommon(a, b));
    }
  });

  it("puts changed lines next to each other", () => {
    const { rows } = compareLines(["a", "b", "c", "d"], ["a", "x", "d", "e"]);
    const text = rows.map(({ left, right, same }) =>
      [left?.text ?? "", same ? "=" : "|", right?.text ?? ""].join(""),
    );
    expect(text).toEqual(["a=a", "b|x", "c|", "d=d", "|e"]);
  });

  it("gives up on lining up very different texts, but still shows everything", () => {
    const a = ["same", ...lines(10_000, "left"), "end"];
    const b = ["same", ...lines(10_000, "right"), "end"];
    const start = performance.now();
    const { rows, rough } = compareLines(a, b);
    expect(performance.now() - start).toBeLessThan(3_000);
    expect(rough).toBe(true);
    expect(rows).toHaveLength(10_002);
    expect(rows.at(0)?.same).toBe(true);
    expect(rows.at(-1)).toMatchObject({ same: true, left: { line: 10_002 } });
    expect(compareLines(a, a).rough).toBe(false);
  });
});
