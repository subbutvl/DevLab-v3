import type { Change, RepoChanges } from "../git/changes";
import { parseDiff } from "../git/diff";
import { findSecrets, type SecretFinding } from "./secrets";

/** Checks what a commit would add for secrets (SPEC-phase-3.md §5). */

/** Each one needs its own call to git. */
export const MAX_CHECKED_FILES = 500;

export interface CommitFinding extends SecretFinding {
  /** Null for the commit message. */
  path: string | null;
}

export interface CommitCheck {
  findings: CommitFinding[];
  /** Files that weren't checked, or only in part. */
  unchecked: string[];
  /** The exact content. A confirmation only counts for this. */
  key: string;
}

export interface CommitCheckIO {
  getChanges: () => Promise<RepoChanges>;
  /** The staged diff of one file. */
  getDiff: (change: Change) => Promise<{ text: string; truncated: boolean }>;
}

/** Fails if anything can't be read. Then nothing may be committed. */
export async function checkCommit(message: string, io: CommitCheckIO): Promise<CommitCheck> {
  const { changes, total } = await io.getChanges();
  const staged = changes.filter((change) => change.staged !== null);
  const findings: CommitFinding[] = findSecrets(message).map((finding) => ({
    ...finding,
    path: null,
  }));
  const unchecked: string[] = [];
  const content: unknown[] = [message];

  for (const [index, change] of staged.entries()) {
    const { path } = change;
    if (change.staged === "deleted") {
      content.push([path, "deleted"]);
      continue; // adds nothing
    }
    if (index >= MAX_CHECKED_FILES) {
      unchecked.push(path);
      content.push([path, "unchecked"]);
      continue;
    }
    const { text, truncated } = await io.getDiff(change);
    content.push([path, text]);
    const diff = parseDiff(text, truncated, Infinity);
    const added = diff.lines.filter((line) => line.type === "added");
    for (const finding of findSecrets(added.map((line) => line.text).join("\n"))) {
      const line = added[finding.line - 1]?.after ?? finding.line;
      findings.push({ ...finding, line, path });
    }
    if (diff.truncated || diff.binary || change.submodule) unchecked.push(path);
  }
  if (total > changes.length) unchecked.push("Changes that aren't in the list");
  return { findings, unchecked, key: JSON.stringify(content) };
}
