/** Compares two texts line by line, side by side. */

export interface SideBySideRow {
  /** Null where the other side has a line that this one doesn't. */
  left: { line: number; text: string } | null;
  right: { line: number; text: string } | null;
  /** The same on both sides. */
  same: boolean;
}

export interface SideBySide {
  rows: SideBySideRow[];
  /** They differ too much to line up, so the middle is simply all left, then all right. */
  rough: boolean;
}

/** Work and memory grow with the square of the differences. */
const MAX_DIFFERENCES = 2_000;

/** The shortest list of changes (Myers), without the same lines at the start and the end. */
export function compareLines(left: readonly string[], right: readonly string[]): SideBySide {
  let start = 0;
  while (start < left.length && start < right.length && left[start] === right[start]) start += 1;
  let end = 0;
  while (
    end < left.length - start &&
    end < right.length - start &&
    left[left.length - 1 - end] === right[right.length - 1 - end]
  ) {
    end += 1;
  }
  const a = left.slice(start, left.length - end);
  const b = right.slice(start, right.length - end);
  const matches = matchLines(a, b);

  const rows: SideBySideRow[] = [];
  const side = (lines: readonly string[], index: number) => {
    const text = lines[index];
    return text === undefined ? null : { line: index + 1, text };
  };
  const same = (x: number, y: number) => {
    rows.push({ left: side(left, x), right: side(right, y), same: true });
  };
  /** Changed lines next to each other, as far as both sides have some. */
  const changed = (x: number, xEnd: number, y: number, yEnd: number) => {
    const height = Math.max(xEnd - x, yEnd - y);
    for (let offset = 0; offset < height; offset += 1) {
      rows.push({
        left: x + offset < xEnd ? side(left, x + offset) : null,
        right: y + offset < yEnd ? side(right, y + offset) : null,
        same: false,
      });
    }
  };

  for (let index = 0; index < start; index += 1) same(index, index);
  let [x, y] = [start, start];
  for (const [matchX, matchY] of matches ?? []) {
    changed(x, start + matchX, y, start + matchY);
    same(start + matchX, start + matchY);
    [x, y] = [start + matchX + 1, start + matchY + 1];
  }
  changed(x, left.length - end, y, right.length - end);
  for (let index = end; index > 0; index -= 1) same(left.length - index, right.length - index);
  return { rows, rough: matches === null };
}

/** The lines that stay, as pairs of indexes, or null if there are too many differences. */
function matchLines(a: readonly string[], b: readonly string[]): [number, number][] | null {
  if (a.length === 0 || b.length === 0) return [];
  const most = Math.min(a.length + b.length, MAX_DIFFERENCES);
  /** For each diagonal, how far right it got. Saved for each step, to find the way back. */
  let reach = new Map<number, number>([[1, 0]]);
  const steps: Map<number, number>[] = [];
  for (let d = 0; d <= most; d += 1) {
    steps.push(reach);
    const next = new Map<number, number>();
    for (let k = -d; k <= d; k += 2) {
      const down = reach.get(k + 1) ?? -1;
      const across = (reach.get(k - 1) ?? -2) + 1;
      let x = k === -d || (k !== d && across - 1 < down) ? down : across;
      let y = x - k;
      while (x < a.length && y < b.length && a[x] === b[y]) {
        x += 1;
        y += 1;
      }
      next.set(k, x);
      if (x >= a.length && y >= b.length) return walkBack(steps, a.length, b.length, d);
    }
    reach = next;
  }
  return null;
}

function walkBack(
  steps: readonly Map<number, number>[],
  endX: number,
  endY: number,
  distance: number,
): [number, number][] {
  const matches: [number, number][] = [];
  let [x, y] = [endX, endY];
  for (let d = distance; d >= 0; d -= 1) {
    const reach = steps[d] ?? new Map<number, number>();
    const k = x - y;
    const left = reach.get(k - 1) ?? -2;
    const up = reach.get(k + 1) ?? -1;
    const previousK = k === -d || (k !== d && left < up) ? k + 1 : k - 1;
    const previousX = d === 0 ? 0 : (reach.get(previousK) ?? 0);
    const previousY = d === 0 ? 0 : previousX - previousK;
    while (x > previousX && y > previousY) {
      x -= 1;
      y -= 1;
      matches.push([x, y]);
    }
    [x, y] = [previousX, previousY];
  }
  return matches.reverse();
}
