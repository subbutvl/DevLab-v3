/** Reads unified diffs, as git writes them with a fixed set of options (git/changes.rs). */

export type DiffLineType = "hunk" | "context" | "added" | "deleted" | "note";

export interface DiffLine {
  type: DiffLineType;
  /** Without the `+`, `-` or space in front. */
  text: string;
  /** Line numbers before and after. Null where there is none. */
  before: number | null;
  after: number | null;
}

export interface ParsedDiff {
  lines: DiffLine[];
  /** Only the start is included. */
  truncated: boolean;
  /** The content can't be compared as text. */
  binary: boolean;
  added: number;
  deleted: number;
}

export const MAX_DIFF_LINES = 5_000;

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;
/** What else is worth knowing from the header of a file. */
const HEADER_NOTE =
  /^(old mode|new mode|deleted file mode|new file mode|rename from|rename to|copy from|copy to) /;

/**
 * Parses the diff of one file. Inside a hunk, the line counts decide what belongs to it, so
 * a deleted line like `-- a/file` (shown as `--- a/file`) isn't taken for a header.
 */
export function parseDiff(text: string, cutOff: boolean, maxLines = MAX_DIFF_LINES): ParsedDiff {
  const result: ParsedDiff = {
    lines: [],
    truncated: cutOff,
    binary: false,
    added: 0,
    deleted: 0,
  };
  const rows = text.split("\n");
  // The last row is empty, or only part of a line if the diff was cut off.
  rows.pop();

  let before = 0;
  let after = 0;
  let beforeLeft = 0;
  let afterLeft = 0;

  for (const row of rows) {
    if (result.lines.length >= maxLines) {
      result.truncated = true;
      break;
    }
    const content = row.slice(1).replace(/\r$/, "");
    const inHunk = beforeLeft > 0 || afterLeft > 0;

    if (row.startsWith("\\")) {
      // "\ No newline at end of file" can also come after the last line of a hunk.
      result.lines.push({ type: "note", text: row.slice(2), before: null, after: null });
    } else if (inHunk && row.startsWith("+")) {
      result.lines.push({ type: "added", text: content, before: null, after });
      result.added += 1;
      after += 1;
      afterLeft -= 1;
    } else if (inHunk && row.startsWith("-")) {
      result.lines.push({ type: "deleted", text: content, before, after: null });
      result.deleted += 1;
      before += 1;
      beforeLeft -= 1;
    } else if (inHunk) {
      result.lines.push({ type: "context", text: content, before, after });
      before += 1;
      after += 1;
      beforeLeft -= 1;
      afterLeft -= 1;
    } else {
      const hunk = HUNK.exec(row);
      if (hunk) {
        before = Number(hunk[1]);
        beforeLeft = Number(hunk[2] ?? 1);
        after = Number(hunk[3]);
        afterLeft = Number(hunk[4] ?? 1);
        result.lines.push({ type: "hunk", text: row, before: null, after: null });
      } else if (row.startsWith("Binary files ")) {
        result.binary = true;
      } else if (HEADER_NOTE.test(row)) {
        result.lines.push({ type: "note", text: row, before: null, after: null });
      }
    }
  }
  return result;
}

/** A file that git doesn't track yet: every line is new. */
export function newFileDiff(text: string): ParsedDiff {
  const rows = text.split("\n");
  const endsWithNewline = rows.at(-1) === "";
  if (endsWithNewline) rows.pop(); // not a line of its own
  const shown = rows.slice(0, MAX_DIFF_LINES);
  const lines: DiffLine[] = shown.map((row, index) => ({
    type: "added",
    text: row,
    before: null,
    after: index + 1,
  }));
  const truncated = shown.length < rows.length;
  if (!truncated && !endsWithNewline) {
    lines.push({ type: "note", text: "No newline at end of file", before: null, after: null });
  }
  return { lines, truncated, binary: false, added: rows.length, deleted: 0 };
}
