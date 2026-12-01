import type { KitDetails } from "./kit";
import {
  formatManifest,
  MANIFEST_PATH,
  parseManifest,
  updateManifest,
  type Manifest,
  type TrackedFile,
} from "./manifest";
import {
  appliedHash,
  isReady,
  planKit,
  writeFor,
  type Choice,
  type FileWrite,
  type PlanFile,
  type PlanIO,
  type ReadyFile,
} from "./plan";
import type { PlaceholderValues } from "./render";

/** Applies a kit to a project (SPEC-phase-3.md §6, ADR-0010). */

/** "track" links the files to the library in `.devlab/kit.json`. "copy" doesn't. */
export type ApplyMode = "track" | "copy";

export type ManifestState =
  | { kind: "none" }
  | { kind: "valid"; manifest: Manifest; version: string }
  /** It's left alone, so files can't be tracked. */
  | { kind: "problem"; message: string };

export interface Preview {
  files: PlanFile[];
  manifest: ManifestState;
}

export async function readManifest(readTarget: PlanIO["readTarget"]): Promise<ManifestState> {
  const file = await readTarget(MANIFEST_PATH);
  if (file.kind !== "text") return file;
  const manifest = parseManifest(file.text);
  return manifest
    ? { kind: "valid", manifest, version: file.version }
    : { kind: "problem", message: `${MANIFEST_PATH} isn't valid.` };
}

/** Reads the library and the project. Changes nothing. */
export async function previewKit(
  kit: KitDetails,
  values: PlaceholderValues,
  io: PlanIO,
): Promise<Preview> {
  const files = await planKit(kit, values, io);
  return { files, manifest: await readManifest(io.readTarget) };
}

/** Why applying isn't possible yet, or null. `choices` are in the order of the files. */
export function applyProblem(
  { files, manifest }: Preview,
  choices: readonly (Choice | null)[],
  mode: ApplyMode,
): string | null {
  if (mode === "track" && manifest.kind === "problem") {
    return `Files can't be tracked: ${manifest.message}`;
  }
  const open = files.filter((_, index) => (choices[index] ?? null) === null).length;
  if (open > 0)
    return open === 1 ? "1 file needs a choice." : `${String(open)} files need a choice.`;
  const used = files.some((file, index) => isReady(file) && choices[index]?.type !== "skip");
  return used ? null : "Every file is skipped.";
}

export interface ApplyIO extends PlanIO {
  /** The last commit of each library file, or null if it was changed. */
  getSources: (paths: string[]) => Promise<(string | null)[]>;
  /** Writes nothing if one file isn't as expected. Stops at the first that fails. */
  writeFiles: (files: FileWrite[]) => Promise<{
    written: string[];
    failed: { path: string; message: string } | null;
  }>;
  saveManifest: (text: string, expected: string | null) => Promise<void>;
}

export interface ApplyRequest {
  kit: KitDetails;
  /** The slug of the kit that each path belongs to. An update can have several. */
  kitOf: (path: string) => string;
  library: Manifest["library"];
  values: PlaceholderValues;
  /** What the user saw and confirmed, with a choice for each file. */
  preview: Preview;
  choices: readonly (Choice | null)[];
  mode: ApplyMode;
}

export type ApplyOutcome =
  /** The library or the project isn't as the user saw it. Nothing was written. */
  | { kind: "changed" }
  | {
      kind: "done";
      written: string[];
      /** Why this file couldn't be written. The ones after it weren't tried. */
      failed: { path: string; message: string } | null;
      /** Why `.devlab/kit.json` couldn't be saved, although the files were written. */
      manifestProblem: string | null;
      /** How many files are linked to the library now. */
      tracked: number;
    };

export async function applyKit(request: ApplyRequest, io: ApplyIO): Promise<ApplyOutcome> {
  const { kit, kitOf, library, values, preview, choices, mode } = request;
  const problem = applyProblem(preview, choices, mode);
  if (problem !== null) throw new Error(problem);

  const used: { file: ReadyFile; choice: Choice; write: FileWrite | null }[] = [];
  for (const [index, file] of preview.files.entries()) {
    const choice = choices[index];
    if (!isReady(file) || !choice || choice.type === "skip") continue;
    used.push({ file, choice, write: writeFor(file, choice) });
  }

  // Before everything is read again: a later change in the library is then noticed.
  const commits =
    mode === "track"
      ? await io.getSources(used.map(({ file }) => `items/${file.entry.itemId}/${file.entry.file}`))
      : [];
  const now = await previewKit(kit, values, io);
  if (JSON.stringify(now) !== JSON.stringify(preview)) return { kind: "changed" };

  const writes = used.flatMap(({ write }) => (write ? [write] : []));
  const { written, failed } =
    writes.length > 0 ? await io.writeFiles(writes) : { written: [], failed: null };

  // Only what is really there now. Files that were the same needed no write.
  const done = new Set(written);
  const track: TrackedFile[] = [];
  const detach: string[] = [];
  for (const [index, { file, write }] of used.entries()) {
    if (write !== null && !done.has(write.path)) continue;
    if (mode === "track") {
      track.push({
        itemId: file.entry.itemId,
        file: file.entry.file,
        kit: kitOf(file.path),
        targetPath: file.path,
        mode: "track",
        sourceCommit: commits[index] ?? null,
        appliedHash: appliedHash(file),
      });
    } else if (write !== null) {
      detach.push(file.path);
    }
  }

  let manifestProblem: string | null = null;
  const { manifest } = preview;
  if (manifest.kind !== "problem") {
    const current = manifest.kind === "valid" ? manifest.manifest : null;
    const version = manifest.kind === "valid" ? manifest.version : null;
    const next = updateManifest(current, { library, track, detach });
    if (next) {
      try {
        await io.saveManifest(formatManifest(next), version);
      } catch (error) {
        manifestProblem = error instanceof Error ? error.message : String(error);
      }
    }
  }
  const tracked = manifestProblem === null ? track.length : 0;
  return { kind: "done", written, failed, manifestProblem, tracked };
}
