/** Groups similar texts by their lines (SPEC-phase-3.md §3). */

/** The lines in both, out of all the different lines in either, at least. */
export const SIMILAR = 0.8;
/** For 0.8 × 5, which isn't exactly 4. */
const EPSILON = 1e-9;

/** Only differences that people see count: not line endings, a BOM or spaces at the end. */
export function normalizeText(text: string): string {
  return text
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n+$/, "");
}

/** The different lines of a normalized text. Blank lines and indentation don't count. */
export function lineSet(text: string): ReadonlySet<string> {
  return new Set(
    text
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== ""),
  );
}

/** Jaccard similarity: the lines in both, out of the lines in either. */
export function similarity(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 && b.size === 0) return 1;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  let shared = 0;
  for (const line of small) if (large.has(line)) shared += 1;
  return shared / (a.size + b.size - shared);
}

export interface Membership {
  /** Index of the main set of its group. A main set has its own index. */
  main: number;
  /** With the main set. 1 for the main set itself. */
  similarity: number;
}

/** Called often. It can wait for a moment, so that nothing freezes, and throw to stop. */
export type Checkpoint = () => Promise<void>;

/**
 * Groups similar sets around main ones. The order decides: each set joins the most similar
 * main set before it (the earlier one if two are equal), or becomes a main set itself. So
 * every member is similar to its main set, and small changes can't add up to a group of
 * very different ones.
 *
 * This gives the same result as comparing each set with every main set. Two similar sets
 * must share one of their rarest lines, so only those that do are compared ("prefix
 * filtering").
 */
export async function groupSimilar(
  sets: readonly ReadonlySet<string>[],
  checkpoint: Checkpoint = () => Promise.resolve(),
): Promise<Membership[]> {
  const counts = new Map<string, number>();
  for (const set of sets) {
    for (const line of set) counts.set(line, (counts.get(line) ?? 0) + 1);
    await checkpoint();
  }
  const rarity = (x: string, y: string) =>
    (counts.get(x) ?? 0) - (counts.get(y) ?? 0) || (x < y ? -1 : 1);

  /** Which main sets have this line among their rarest. */
  const index = new Map<string, number[]>();
  const result: Membership[] = [];
  for (const [own, set] of sets.entries()) {
    await checkpoint();
    // With fewer shared lines than this, they can't be similar.
    const needed = Math.ceil(SIMILAR * set.size - EPSILON);
    const rarest = [...set].sort(rarity).slice(0, set.size - needed + 1);
    const candidates = new Set(rarest.flatMap((line) => index.get(line) ?? []));

    let best: Membership | null = null;
    for (const main of [...candidates].sort((a, b) => a - b)) {
      const other = sets[main];
      if (!other) continue;
      const ratio = Math.min(other.size, set.size) / Math.max(other.size, set.size);
      if (ratio < SIMILAR - EPSILON) continue;
      const value = similarity(other, set);
      if (value >= SIMILAR && (best === null || value > best.similarity)) {
        best = { main, similarity: value };
      }
    }
    if (best === null) {
      for (const line of rarest) {
        const mains = index.get(line);
        if (mains) mains.push(own);
        else index.set(line, [own]);
      }
    }
    result.push(best ?? { main: own, similarity: 1 });
  }
  return result;
}
