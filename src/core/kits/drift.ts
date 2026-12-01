import { mapLimit } from "../utils/mapLimit";
import { readManifest } from "./apply";
import type { KitDetails, KitEntry } from "./kit";
import { formatManifest, updateManifest, type Manifest, type TrackedFile } from "./manifest";
import type { ExistingFile, PlanIO, SourceFile } from "./plan";
import { render, type PlaceholderValues } from "./render";
import { sha256 } from "./sha256";
import { isMcpTarget, targetProblem } from "./targets";

/**
 * Compares tracked files with the library (SPEC-phase-3.md §7, ADR-0005). The manifest can
 * come from anyone, so its paths follow the same rules as kits before anything is read.
 */

/** Files that are compared at the same time. */
const CONCURRENCY = 8;

export type DriftState =
  | "in-sync"
  | "update-available"
  | "local-changes"
  /** Both changed. */
  | "diverged"
  /** It isn't in the project any more. */
  | "missing"
  /** It can't be compared. */
  | "unknown";

export interface DriftFile {
  file: TrackedFile;
  state: DriftState;
  /** Why it can't be compared, or null. */
  problem: string | null;
  isMcp: boolean;
}

/** `local` is null if the project doesn't have the file. All are hashes. */
export function driftState(hashes: {
  applied: string;
  local: string | null;
  library: string;
}): DriftState {
  const { applied, local, library } = hashes;
  if (local === null) return "missing";
  // Also if both were changed in the same way: there is nothing to update.
  if (local === library) return "in-sync";
  if (local === applied) return "update-available";
  return library === applied ? "local-changes" : "diverged";
}

/** Whether the library has something to offer for this file. */
export function canUpdate({ state }: DriftFile): boolean {
  return state === "update-available" || state === "diverged" || state === "missing";
}

/**
 * Another library can have other files with the same ids. The remote only counts if both
 * have one, because it can be set later.
 */
export function isSameLibrary(a: Manifest["library"], b: Manifest["library"]): boolean {
  return a.name === b.name && (a.remote === null || b.remote === null || a.remote === b.remote);
}

export const hashOf = (text: string) => `sha256:${sha256(text)}`;

const entryOf = ({ itemId, file, targetPath }: TrackedFile): KitEntry => ({
  itemId,
  file,
  targetPath,
});

/** Both versions of a tracked file now. */
export interface TrackedTexts {
  local: ExistingFile;
  /** With this project's placeholders. */
  library: SourceFile;
}

/** Reads nothing if the path isn't allowed. */
export async function readTracked(
  file: TrackedFile,
  values: PlaceholderValues,
  io: PlanIO,
): Promise<TrackedTexts> {
  const problem = targetProblem(file.targetPath);
  if (problem !== null) {
    return {
      local: { kind: "problem", message: problem },
      library: { kind: "problem", message: problem },
    };
  }
  const [source, local] = await Promise.all([
    io.readSource(entryOf(file)),
    io.readTarget(file.targetPath),
  ]);
  const library: SourceFile =
    source.kind === "text"
      ? { kind: "text", text: render(source.text, file.targetPath, values).text }
      : source;
  return { local, library };
}

/** Only keeps the states, not the texts. `library` is null if there is none to use. */
export async function checkDrift(
  manifest: Manifest,
  library: Manifest["library"] | null,
  values: PlaceholderValues,
  io: PlanIO,
  isCancelled: () => boolean = () => false,
): Promise<DriftFile[]> {
  let general: string | null = null;
  if (library === null) general = "Your library can't be used. Set it up in Library.";
  else if (!isSameLibrary(manifest.library, library)) {
    general = `It comes from another library, “${manifest.library.name}”.`;
  }
  return mapLimit(manifest.files, CONCURRENCY, async (file): Promise<DriftFile> => {
    const base = { file, isMcp: isMcpTarget(file.targetPath) };
    const unknown = (problem: string): DriftFile => ({ ...base, state: "unknown", problem });
    if (general !== null) return unknown(general);
    if (isCancelled()) return unknown("Cancelled.");
    const texts = await readTracked(file, values, io);
    if (texts.local.kind === "problem") return unknown(texts.local.message);
    if (texts.library.kind === "problem") return unknown(texts.library.message);
    const state = driftState({
      applied: file.appliedHash,
      local: texts.local.kind === "text" ? hashOf(texts.local.text) : null,
      library: hashOf(texts.library.text),
    });
    return { ...base, state, problem: null };
  });
}

/** What to apply to update these files. It isn't saved as a kit. */
export function updateKit(files: readonly DriftFile[]): KitDetails {
  return {
    id: "update",
    name: "Update from library",
    description: "",
    items: files.filter(canUpdate).map(({ file }) => entryOf(file)),
  };
}

export interface DetachIO {
  readTarget: PlanIO["readTarget"];
  saveManifest: (text: string, expected: string | null) => Promise<void>;
}

/** Stops tracking a file. The file itself doesn't change. */
export async function detachFile(targetPath: string, io: DetachIO): Promise<void> {
  const state = await readManifest(io.readTarget);
  if (state.kind === "problem") throw new Error(state.message);
  if (state.kind === "none") return; // nothing is tracked
  const { manifest, version } = state;
  const change = { library: manifest.library, track: [], detach: [targetPath] };
  const next = updateManifest(manifest, change);
  if (next) await io.saveManifest(formatManifest(next), version);
}
