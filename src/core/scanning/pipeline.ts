import { basename, joinPath, relJoin } from "../paths";
import { PROVIDERS } from "../providers/registry";
import type { DetectContext, StackProvider } from "../providers/types";
import type { ArtifactDir, DetectionError, ProjectDraft, ScanCandidate, StackInfo } from "../types";
import { mapLimit } from "../utils/mapLimit";
import { README_READ_BYTES, summarizeMarkdown } from "./readme";

/** I/O the pipeline needs, injected by the caller (src/lib/ipc in the app, fakes in tests). */
export interface ScanIO {
  /** Reads up to `maxBytes` of a text file. Resolves to null if it doesn't exist. */
  readText(absolutePath: string, maxBytes: number): Promise<string | null>;
  /** Existence of each path, in input order. */
  exists(absolutePaths: string[]): Promise<boolean[]>;
}

/** Manifests are small; this keeps one huge file from stalling a scan. */
export const MANIFEST_READ_BYTES = 256 * 1024;

const README_NAMES = ["README.md", "readme.md", "Readme.md"];

/** Markers and skip folders to send to `scan_roots`, from every provider. */
export function scanFilters(
  providers: readonly StackProvider[] = PROVIDERS,
  extraSkipDirs: readonly string[] = [],
): { markers: string[]; skipDirs: string[] } {
  const markers = new Set(providers.flatMap((provider) => provider.markers));
  // Rust skips by folder name, so `src-tauri/target` style entries contribute "target".
  const artifactNames = providers.flatMap((provider) =>
    provider.artifactDirs.map((dir) => basename(dir)),
  );
  const skipDirs = new Set([...artifactNames, ...extraSkipDirs]);
  return { markers: [...markers], skipDirs: [...skipDirs] };
}

function createContext(candidate: ScanCandidate, io: ScanIO): DetectContext {
  const texts = new Map<string, Promise<string | null>>();
  const existence = new Map<string, Promise<boolean>>();
  return {
    projectPath: candidate.path,
    markersFound: candidate.markersFound,
    readText(relPath) {
      let text = texts.get(relPath);
      if (!text) {
        text = io.readText(joinPath(candidate.path, relPath), MANIFEST_READ_BYTES);
        texts.set(relPath, text);
      }
      return text;
    },
    exists(relPath) {
      let found = existence.get(relPath);
      if (!found) {
        found = io.exists([joinPath(candidate.path, relPath)]).then((result) => result[0] === true);
        existence.set(relPath, found);
      }
      return found;
    },
  };
}

async function readmeSummary(candidate: ScanCandidate, io: ScanIO): Promise<string> {
  for (const name of README_NAMES) {
    const text = await io.readText(joinPath(candidate.path, name), README_READ_BYTES);
    if (text !== null) return summarizeMarkdown(text);
  }
  return "";
}

async function findArtifacts(
  candidate: ScanCandidate,
  stacks: StackInfo[],
  providers: readonly StackProvider[],
  io: ScanIO,
): Promise<ArtifactDir[]> {
  const wanted: ArtifactDir[] = [];
  const seen = new Set<string>();
  for (const stack of stacks) {
    const provider = providers.find((p) => p.id === stack.stack);
    for (const dir of provider?.artifactDirs ?? []) {
      const path = relJoin(stack.root, dir);
      if (seen.has(path)) continue;
      seen.add(path);
      wanted.push({ name: basename(dir), path, stack: stack.stack });
    }
  }
  if (wanted.length === 0) return [];
  const exists = await io.exists(wanted.map((artifact) => joinPath(candidate.path, artifact.path)));
  return wanted.filter((_, index) => exists[index] === true);
}

/** Runs every provider on one candidate. A failing provider is recorded, not thrown. */
export async function detectProject(
  candidate: ScanCandidate,
  io: ScanIO,
  providers: readonly StackProvider[] = PROVIDERS,
): Promise<ProjectDraft> {
  const ctx = createContext(candidate, io);
  const stacks: StackInfo[] = [];
  const detectionErrors: DetectionError[] = [];

  const ordered = [...providers].sort((a, b) => b.priority - a.priority);
  for (const provider of ordered) {
    try {
      stacks.push(...((await provider.detect(ctx)) ?? []));
    } catch (error) {
      detectionErrors.push({
        stack: provider.id,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const readme = await readmeSummary(candidate, io).catch(() => "");
  const fallback = stacks.find((stack) => stack.manifestDescription)?.manifestDescription ?? "";

  return {
    rootId: candidate.rootId,
    path: candidate.path,
    name: basename(candidate.path),
    description: readme || fallback,
    stacks,
    primaryStack: stacks[0]?.stack ?? null,
    hasGit: candidate.hasGit,
    dirModifiedAt: candidate.dirModifiedAt,
    artifacts: await findArtifacts(candidate, stacks, ordered, io).catch(() => []),
    detectionErrors,
    activity: null,
  };
}

export interface DetectProjectsOptions {
  providers?: readonly StackProvider[];
  /** Projects processed in parallel (SPEC-phase-1.md §6: 8). */
  concurrency?: number;
  onProgress?: (done: number, total: number) => void;
}

/** Turns scan candidates into drafts, in input order. */
export function detectProjects(
  candidates: readonly ScanCandidate[],
  io: ScanIO,
  options: DetectProjectsOptions = {},
): Promise<ProjectDraft[]> {
  const { providers = PROVIDERS, concurrency = 8, onProgress } = options;
  let done = 0;
  return mapLimit(candidates, concurrency, async (candidate) => {
    const draft = await detectProject(candidate, io, providers);
    done += 1;
    onProgress?.(done, candidates.length);
    return draft;
  });
}
