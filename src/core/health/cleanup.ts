/**
 * Cleaning up build folders (SPEC-phase-7.md §5). Pure: the sizes and statuses are passed
 * in, and Rust checks and moves the folders.
 */
import { PROJECT_STATUSES, type ProjectStatus } from "@/core/activity/status";
import { matchesQuery, type ProjectSize, type SizedProject } from "./sizes";

export interface CleanupProject extends SizedProject {
  missing: boolean;
  artifacts: readonly { name: string; path: string }[];
}

export interface CleanupFilters {
  statuses: readonly ProjectStatus[];
  /** Build folder names that are left out. New names are in until they're turned off. */
  hiddenNames: readonly string[];
  minBytes: number;
  /** Matches the project's name or path, or the folder, ignoring case. */
  query: string;
}

export const DEFAULT_CLEANUP_FILTERS: CleanupFilters = {
  statuses: ["dormant", "stale"],
  hiddenNames: [],
  minBytes: 0,
  query: "",
};

export const MIN_SIZES = [
  { label: "Any size", bytes: 0 },
  { label: "10 MB or more", bytes: 10 * 1024 * 1024 },
  { label: "100 MB or more", bytes: 100 * 1024 * 1024 },
  { label: "1 GB or more", bytes: 1024 * 1024 * 1024 },
] as const;

export interface CleanupCandidate<P extends CleanupProject> {
  /** Unique: the project's id and the folder's path. */
  key: string;
  project: P;
  /** Relative to the project. */
  path: string;
  name: string;
  /** As last measured. */
  bytes: number;
  status: ProjectStatus;
}

export interface CleanupList<P extends CleanupProject> {
  /** The largest first. */
  candidates: CleanupCandidate<P>[];
  /** Projects that match the filters but have no size yet. */
  unmeasured: P[];
  /** Every build folder name of the projects, for the filter. */
  names: string[];
}

export const candidateKey = (projectId: string, path: string) => `${projectId}\u0000${path}`;

/**
 * The build folders that match the filters. A project whose activity isn't known yet counts
 * as stale. Missing projects and folders that are empty or gone aren't listed.
 */
export function cleanupCandidates<P extends CleanupProject>(
  projects: readonly P[],
  sizes: readonly ProjectSize[],
  statusOf: (project: P) => ProjectStatus | null,
  filters: CleanupFilters,
): CleanupList<P> {
  const byProject = new Map(sizes.map((size) => [size.projectId, size]));
  const names = new Set<string>();
  const candidates: CleanupCandidate<P>[] = [];
  const unmeasured: P[] = [];
  for (const project of projects) {
    if (project.missing) continue;
    for (const artifact of project.artifacts) names.add(artifact.name);
    const status = statusOf(project) ?? "stale";
    if (!filters.statuses.includes(status)) continue;
    const matching = project.artifacts.filter((a) => !filters.hiddenNames.includes(a.name));
    if (matching.length === 0) continue;
    const size = byProject.get(project.id);
    if (!size) {
      const found = matching.some((a) =>
        matchesQuery(filters.query, project.name, project.path, a.path),
      );
      if (found) unmeasured.push(project);
      continue;
    }
    for (const artifact of matching) {
      const bytes = size.artifacts.find((a) => a.path === artifact.path)?.bytes ?? 0;
      if (bytes === 0 || bytes < filters.minBytes) continue;
      if (!matchesQuery(filters.query, project.name, project.path, artifact.path)) continue;
      candidates.push({
        key: candidateKey(project.id, artifact.path),
        project,
        path: artifact.path,
        name: artifact.name,
        bytes,
        status,
      });
    }
  }
  candidates.sort(
    (a, b) =>
      b.bytes - a.bytes ||
      a.project.name.localeCompare(b.project.name) ||
      a.path.localeCompare(b.path),
  );
  return { candidates, unmeasured, names: [...names].sort((a, b) => a.localeCompare(b)) };
}

export type CleanupSort = "size" | "name" | "activity";

/** Sorts a copy. Ties go by project name and folder. */
export function sortCandidates<P extends CleanupProject>(
  candidates: readonly CleanupCandidate<P>[],
  sort: CleanupSort,
  descending: boolean,
): CleanupCandidate<P>[] {
  const byName = (a: CleanupCandidate<P>, b: CleanupCandidate<P>) =>
    a.project.name.localeCompare(b.project.name) || a.path.localeCompare(b.path);
  const key = (c: CleanupCandidate<P>) =>
    sort === "size" ? c.bytes : sort === "activity" ? PROJECT_STATUSES.indexOf(c.status) : 0;
  const direction = descending ? -1 : 1;
  return [...candidates].sort((a, b) => {
    if (sort === "name") return byName(a, b) * direction;
    return (key(a) - key(b)) * direction || byName(a, b);
  });
}

export interface CleanupRequest {
  path: string;
  artifacts: string[];
}

/** One entry per project, in the order the folders first appear. */
export function cleanupRequest(
  folders: readonly { project: { path: string }; path: string }[],
): CleanupRequest[] {
  const byPath = new Map<string, CleanupRequest>();
  for (const folder of folders) {
    const entry = byPath.get(folder.project.path) ?? { path: folder.project.path, artifacts: [] };
    if (!entry.artifacts.includes(folder.path)) entry.artifacts.push(folder.path);
    byPath.set(folder.project.path, entry);
  }
  return [...byPath.values()];
}

/** What Rust returns for one project (`health_clean_check`, `health_clean`). */
export interface FolderResults {
  path: string;
  error: { message: string } | null;
  folders: readonly { path: string; bytes: number | null; error: { message: string } | null }[];
}

export interface ReviewedFolder<P> {
  project: P;
  path: string;
}

export interface CleanupReview<P> {
  /** With their size now. */
  move: (ReviewedFolder<P> & { bytes: number })[];
  /** With why. */
  stay: (ReviewedFolder<P> & { reason: string })[];
  totalBytes: number;
  /** Cancelled before every folder was checked. */
  cancelled: boolean;
}

function resultFor(
  results: readonly FolderResults[],
  projectPath: string,
  path: string,
): { found: boolean; bytes: number | null; reason: string | null } {
  const project = results.find((r) => r.path === projectPath);
  if (!project) return { found: false, bytes: null, reason: null };
  if (project.error) return { found: true, bytes: null, reason: project.error.message };
  const folder = project.folders.find((f) => f.path === path);
  if (!folder) return { found: false, bytes: null, reason: null };
  return { found: true, bytes: folder.bytes, reason: folder.error?.message ?? null };
}

/** Sorts the checked folders into those that will move and those that stay. */
export function reviewCleanup<P extends { path: string }>(
  folders: readonly ReviewedFolder<P>[],
  results: readonly FolderResults[],
): CleanupReview<P> {
  const review: CleanupReview<P> = { move: [], stay: [], totalBytes: 0, cancelled: false };
  for (const folder of folders) {
    const result = resultFor(results, folder.project.path, folder.path);
    if (!result.found) {
      review.cancelled = true;
      continue;
    }
    if (result.reason !== null || result.bytes === null) {
      review.stay.push({ ...folder, reason: result.reason ?? "It couldn't be checked." });
      continue;
    }
    review.move.push({ ...folder, bytes: result.bytes });
    review.totalBytes += result.bytes;
  }
  review.move.sort((a, b) => b.bytes - a.bytes);
  return review;
}

export interface CleanupOutcome<P> {
  moved: (ReviewedFolder<P> & { bytes: number })[];
  failed: (ReviewedFolder<P> & { reason: string })[];
  freedBytes: number;
  /** Cancelled before every folder was moved. */
  cancelled: boolean;
}

/** What happened to each confirmed folder. `bytes` are their sizes from the check. */
export function cleanupOutcome<P extends { path: string }>(
  folders: readonly (ReviewedFolder<P> & { bytes: number })[],
  results: readonly FolderResults[],
): CleanupOutcome<P> {
  const outcome: CleanupOutcome<P> = { moved: [], failed: [], freedBytes: 0, cancelled: false };
  for (const folder of folders) {
    const result = resultFor(results, folder.project.path, folder.path);
    if (!result.found) {
      outcome.cancelled = true;
    } else if (result.reason !== null) {
      outcome.failed.push({ project: folder.project, path: folder.path, reason: result.reason });
    } else {
      outcome.moved.push(folder);
      outcome.freedBytes += folder.bytes;
    }
  }
  return outcome;
}
