import type { ChangeKind } from "./changes";

/** Commits, as the History view shows them (SPEC-phase-2.md §6). */

export interface LogEntry {
  hash: string;
  parents: string[];
  author: string;
  date: string;
  subject: string;
}

export type LabelKind = "head" | "branch" | "remote" | "tag";

/** The name of a branch or tag, next to its commit. */
export interface Label {
  hash: string;
  name: string;
  kind: LabelKind;
}

export interface CommitFile {
  path: string;
  original: string | null;
  kind: ChangeKind;
}

export interface CommitInfo {
  hash: string;
  parents: string[];
  /** "Name <email>" */
  author: string;
  committer: string;
  authorDate: string;
  commitDate: string;
  message: string;
  files: CommitFile[];
  totalFiles: number;
}

const KIND_ORDER: readonly LabelKind[] = ["head", "branch", "remote", "tag"];

/** The labels of each commit: branches before remote ones and tags. */
export function labelsByHash(labels: readonly Label[]): ReadonlyMap<string, Label[]> {
  const found = new Map<string, Label[]>();
  for (const label of labels) {
    const list = found.get(label.hash);
    if (list) list.push(label);
    else found.set(label.hash, [label]);
  }
  for (const list of found.values()) {
    list.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  }
  return found;
}

/** Long enough to be unique in almost every repository. */
export function shortHash(hash: string): string {
  return hash.slice(0, 8);
}
