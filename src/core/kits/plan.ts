import type { KitDetails, KitEntry } from "./kit";
import { entryProblem } from "./kit";
import { render, type PlaceholderValues } from "./render";
import { sha256 } from "./sha256";
import { isMcpTarget } from "./targets";

/** What applying a kit to a project would do (SPEC-phase-3.md §6). Reads only. */

export type SourceFile = { kind: "text"; text: string } | { kind: "problem"; message: string };

export type ExistingFile =
  | { kind: "none" }
  | { kind: "text"; text: string; version: string }
  | { kind: "problem"; message: string };

export interface PlanIO {
  /** A file of a library item. Never fails. */
  readSource: (entry: KitEntry) => Promise<SourceFile>;
  /** A file in the project. Never fails. */
  readTarget: (path: string) => Promise<ExistingFile>;
}

interface PlanBase {
  entry: KitEntry;
  path: string;
  /** Other programs can start what is in it. Only shown when asked, like all MCP settings. */
  isMcp: boolean;
}

export type PlanFile =
  /** It can't be applied. */
  | (PlanBase & { status: "blocked"; problem: string })
  | (PlanBase & {
      /** "same" needs no change, and "conflict" needs a choice. */
      status: "new" | "same" | "conflict";
      /** The library's text with this project's placeholders. */
      text: string;
      /** Placeholders that stay in it. */
      left: string[];
      /** The project's text and version. Null for new files. */
      existing: { text: string; version: string } | null;
    });

export type ReadyFile = Exclude<PlanFile, { status: "blocked" }>;

export const isReady = (file: PlanFile): file is ReadyFile => file.status !== "blocked";

export async function planKit(
  kit: KitDetails,
  values: PlaceholderValues,
  io: PlanIO,
): Promise<PlanFile[]> {
  const files: PlanFile[] = [];
  for (const [index, entry] of kit.items.entries()) {
    const path = entry.targetPath.trim();
    const base: PlanBase = { entry, path, isMcp: isMcpTarget(path) };
    const problem = entryProblem(entry, kit.items.slice(0, index));
    if (problem !== null) {
      files.push({ ...base, status: "blocked", problem });
      continue;
    }
    const source = await io.readSource(entry);
    if (source.kind === "problem") {
      files.push({ ...base, status: "blocked", problem: source.message });
      continue;
    }
    const target = await io.readTarget(path);
    if (target.kind === "problem") {
      files.push({ ...base, status: "blocked", problem: target.message });
      continue;
    }
    const { text, left } = render(source.text, path, values);
    if (target.kind === "none") {
      files.push({ ...base, status: "new", text, left, existing: null });
    } else {
      const status = target.text === text ? "same" : "conflict";
      const existing = { text: target.text, version: target.version };
      files.push({ ...base, status, text, left, existing });
    }
  }
  return files;
}

/** What the user wants for one file. Conflicts and new MCP settings start without one. */
export type Choice = { type: "apply" } | { type: "skip" } | { type: "merge"; text: string };

export function defaultChoice(file: PlanFile): Choice | null {
  if (file.status === "blocked") return { type: "skip" };
  // New MCP settings can start programs, so they need a choice too.
  if (file.status === "conflict" || (file.isMcp && file.status === "new")) return null;
  return { type: "apply" };
}

export interface FileWrite {
  path: string;
  text: string;
  /** The version that the user saw, or null if there was no file. */
  expected: string | null;
}

/** The change to write, or null if this file doesn't change. */
export function writeFor(file: ReadyFile, choice: Choice): FileWrite | null {
  if (choice.type === "skip") return null;
  const text = choice.type === "merge" ? choice.text : file.text;
  if (file.existing !== null && text === file.existing.text) return null;
  return { path: file.path, text, expected: file.existing?.version ?? null };
}

/** The hash for the manifest: always of the library's text, also after a merge. */
export function appliedHash(file: ReadyFile): string {
  return `sha256:${sha256(file.text)}`;
}
