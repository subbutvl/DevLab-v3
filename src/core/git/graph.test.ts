import { describe, expect, it } from "vitest";
import { buildGraph, type GraphCommit } from "./graph";

/** "c: a b" is the commit c with the parents a and b. */
const commits = (...lines: string[]): GraphCommit[] =>
  lines.map((line) => {
    const [hash = "", parents = ""] = line.split(":");
    return { hash, parents: parents.split(" ").filter((parent) => parent !== "") };
  });

const line = (from: number, to: number) => ({ from, to });

/** Every line continues in the next row, and every dot is where its children lead. */
function expectConnected(list: GraphCommit[]) {
  const rows = buildGraph(list);
  for (const [index, row] of rows.entries()) {
    const below = rows[index + 1];
    if (below) {
      const ends = [...new Set(row.bottom.map(({ to }) => to))].sort();
      expect(below.top.map(({ from }) => from).sort()).toEqual(ends);
    }
    expect(row.bottom.filter(({ from }) => from === row.column).length).toBeGreaterThanOrEqual(
      new Set(list[index]?.parents).size,
    );
  }
  return rows;
}

describe("buildGraph", () => {
  it("draws a straight line", () => {
    expect(expectConnected(commits("c:b", "b:a", "a:"))).toEqual([
      { column: 0, top: [], bottom: [line(0, 0)], width: 1 },
      { column: 0, top: [line(0, 0)], bottom: [line(0, 0)], width: 1 },
      { column: 0, top: [line(0, 0)], bottom: [], width: 1 },
    ]);
    expect(buildGraph([])).toEqual([]);
  });

  it("draws a branch and its merge", () => {
    const rows = expectConnected(commits("merge:main side", "main:base", "side:base", "base:"));
    expect(rows.map((row) => row.column)).toEqual([0, 0, 1, 0]);
    expect(rows[0]?.bottom).toEqual([line(0, 0), line(0, 1)]);
    expect(rows[1]).toMatchObject({ top: [line(0, 0), line(1, 1)], width: 2 });
    // Both lines end in the commit they started from.
    expect(rows[3]).toEqual({
      column: 0,
      top: [line(0, 0), line(1, 0)],
      bottom: [],
      width: 2,
    });
  });

  it("draws branches that aren't merged", () => {
    const rows = expectConnected(commits("a2:base", "b1:base", "base:root", "root:"));
    expect(rows.map((row) => row.column)).toEqual([0, 1, 0, 0]);
    expect(rows[3]?.width).toBe(1);
  });

  it("uses a free column again for another root", () => {
    const rows = expectConnected(commits("b:a", "a:", "y:x", "x:"));
    expect(rows.map((row) => row.column)).toEqual([0, 0, 0, 0]);
    expect(rows[2]?.top).toEqual([]);
    const side = expectConnected(commits("a3:a2", "x:", "a2:a1", "y:", "a1:"));
    expect(side.map((row) => row.column)).toEqual([0, 1, 0, 1, 0]);
  });

  it("joins a line that already waits for the merged commit", () => {
    const rows = expectConnected(
      commits("other:shared", "merge:main shared", "main:root", "shared:root", "root:"),
    );
    expect(rows.map((row) => row.column)).toEqual([0, 1, 1, 0, 0]);
    expect(rows[1]?.bottom).toEqual([line(0, 0), line(1, 1), line(1, 0)]);
  });

  it("draws merges of more than two branches, and repeated parents", () => {
    const rows = expectConnected(commits("m:a b c", "a:r", "b:r", "c:r", "r:"));
    expect(rows[0]).toMatchObject({ width: 3 });
    expect(rows[4]?.top).toEqual([line(0, 0), line(1, 0), line(2, 0)]);
    expect(expectConnected(commits("m:a a", "a:"))[0]?.bottom).toEqual([line(0, 0)]);
  });

  it("keeps lines going to commits that aren't loaded, and never changes rows above", () => {
    const all = commits("m2:m1 s2", "s2:s1", "m1:m0 t1", "t1:s1", "s1:m0", "m0:old", "old:");
    const complete = expectConnected(all);
    for (let count = 1; count <= all.length; count += 1) {
      expect(buildGraph(all.slice(0, count))).toEqual(complete.slice(0, count));
    }
    expect(buildGraph(all.slice(0, 6)).at(-1)?.bottom).toEqual([line(0, 0)]);
  });

  it("is fast for many commits", () => {
    const many = Array.from({ length: 20_000 }, (_, index) => ({
      hash: String(index),
      parents: index % 10 === 0 ? [String(index + 1), String(index + 5)] : [String(index + 1)],
    }));
    const start = performance.now();
    const rows = buildGraph(many);
    expect(performance.now() - start).toBeLessThan(1_000);
    expect(Math.max(...rows.map((row) => row.width))).toBeLessThan(5);
  });
});
