/** Works out the branch graph next to the history (SPEC-phase-2.md §6). */

export interface GraphCommit {
  hash: string;
  parents: readonly string[];
}

/** From a column at the start of half a row to a column at its end. */
export interface GraphLine {
  from: number;
  to: number;
}

export interface GraphRow {
  /** Where the commit's dot is. */
  column: number;
  /** From the row above to the middle of this one. */
  top: GraphLine[];
  /** From the middle of this row to the one below. */
  bottom: GraphLine[];
  /** How many columns this row uses. */
  width: number;
}

/**
 * Each column waits for one commit, or is free (null). Every commit must come before its
 * parents. Parents that aren't loaded yet keep their line going down, so loading more
 * commits never changes the rows above.
 */
export function buildGraph(commits: readonly GraphCommit[]): GraphRow[] {
  const columns: (string | null)[] = [];
  /** The first free column, or a new one on the right. */
  const free = () => {
    const index = columns.indexOf(null);
    return index === -1 ? columns.length : index;
  };

  return commits.map(({ hash, parents }) => {
    const before = [...columns];
    const waiting = columns.indexOf(hash);
    const column = waiting === -1 ? free() : waiting;

    // Every line that waited for this commit ends in its dot. The others go straight down.
    const top = linesFor(before, (wanted, index) => (wanted === hash ? column : index));
    for (const [index, wanted] of columns.entries()) {
      if (wanted === hash) columns[index] = null;
    }
    const passing = [...columns];

    const bottom = linesFor(passing, (_, index) => index);
    const unique = [...new Set(parents)];
    for (const [index, parent] of unique.entries()) {
      // The first parent stays below the commit, so a branch is one straight line. The
      // others join a line that already waits for them.
      const existing = index === 0 ? -1 : columns.indexOf(parent);
      const target = index === 0 ? column : existing === -1 ? free() : existing;
      columns[target] = parent;
      bottom.push({ from: column, to: target });
    }

    const used = [...top, ...bottom].flatMap(({ from, to }) => [from, to]);
    while (columns.length > 0 && columns.at(-1) === null) columns.pop();
    return { column, top, bottom, width: Math.max(column, ...used) + 1 };
  });
}

function linesFor(
  columns: readonly (string | null)[],
  target: (wanted: string, index: number) => number,
): GraphLine[] {
  return columns.flatMap((wanted, index) =>
    wanted === null ? [] : [{ from: index, to: target(wanted, index) }],
  );
}
