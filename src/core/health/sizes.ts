/**
 * Disk sizes of projects (SPEC-phase-7.md §4). Pure: the sizes come from Rust and SQLite.
 */

export interface ArtifactSize {
  /** Relative to the project, with `/`. */
  path: string;
  bytes: number;
}

export interface ProjectSize {
  projectId: string;
  totalBytes: number;
  files: number;
  artifacts: ArtifactSize[];
  /** Folders or files that couldn't be read. */
  unreadable: number;
  links: number;
  /** Stopped at the limit, so the size is too small. */
  truncated: boolean;
  measuredAt: string;
}

/** What a row needs to know about its project. */
export interface SizedProject {
  id: string;
  name: string;
  path: string;
  lastActivityAt: string | null;
  dirModifiedAt: string | null;
  /** When the project was last scanned. */
  scannedAt: string;
}

export interface SizeRow<P extends SizedProject> {
  project: P;
  size: ProjectSize | null;
  /** The build folders together. */
  artifactBytes: number;
  /** Measured before the project's last scan or change. */
  old: boolean;
  /** Some of it couldn't be counted. */
  incomplete: boolean;
}

const later = (a: string | null, b: string | null): string | null => {
  if (a === null) return b;
  if (b === null) return a;
  return a > b ? a : b;
};

export function artifactBytes(size: ProjectSize): number {
  return size.artifacts.reduce((sum, artifact) => sum + artifact.bytes, 0);
}

/** Largest first. Projects without a size come last, by name. */
export function sizeRows<P extends SizedProject>(
  projects: readonly P[],
  sizes: readonly ProjectSize[],
): SizeRow<P>[] {
  const byProject = new Map(sizes.map((size) => [size.projectId, size]));
  const rows = projects.map((project): SizeRow<P> => {
    const size = byProject.get(project.id) ?? null;
    const changed = later(later(project.lastActivityAt, project.dirModifiedAt), project.scannedAt);
    return {
      project,
      size,
      artifactBytes: size ? artifactBytes(size) : 0,
      old: size !== null && changed !== null && changed > size.measuredAt,
      incomplete: size !== null && (size.truncated || size.unreadable > 0),
    };
  });
  return rows.sort((a, b) => {
    if (a.size && b.size) return b.size.totalBytes - a.size.totalBytes;
    if (a.size) return -1;
    if (b.size) return 1;
    return a.project.name.localeCompare(b.project.name);
  });
}

export interface SizeTotals {
  measured: number;
  /** All measured projects together. */
  totalBytes: number;
  /** Their build folders together: what a cleanup could free. */
  artifactBytes: number;
}

export function sizeTotals(rows: readonly SizeRow<SizedProject>[]): SizeTotals {
  const measured = rows.filter((row) => row.size !== null);
  return {
    measured: measured.length,
    totalBytes: measured.reduce((sum, row) => sum + (row.size?.totalBytes ?? 0), 0),
    artifactBytes: measured.reduce((sum, row) => sum + row.artifactBytes, 0),
  };
}

/** What Rust returns for one project (`health_measure`). */
export interface MeasureResult {
  measurement: (Omit<ProjectSize, "projectId" | "measuredAt"> & { cancelled: boolean }) | null;
  error: { message: string } | null;
}

export interface CollectedSizes {
  /** To store. */
  sizes: ProjectSize[];
  failed: { name: string; message: string }[];
  /** Cancelled before every project was measured. */
  cancelled: boolean;
}

/**
 * Turns the results into sizes to store. They're in the order of `projects`, and only the
 * ones after a cancel are missing (a project that reaches the limit comes back truncated). A project that was only partly measured isn't stored,
 * because its size would be too small.
 */
export function collectSizes(
  projects: readonly { id: string; name: string }[],
  results: readonly MeasureResult[],
  now: string,
): CollectedSizes {
  const collected: CollectedSizes = {
    sizes: [],
    failed: [],
    cancelled: results.length < projects.length,
  };
  for (const [index, result] of results.entries()) {
    const project = projects[index];
    if (!project) continue;
    const { measurement } = result;
    if (measurement === null) {
      collected.failed.push({
        name: project.name,
        message: result.error?.message ?? "Unknown error",
      });
      continue;
    }
    if (measurement.cancelled) {
      collected.cancelled = true;
      continue;
    }
    collected.sizes.push({
      projectId: project.id,
      totalBytes: measurement.totalBytes,
      files: measurement.files,
      artifacts: measurement.artifacts,
      unreadable: measurement.unreadable,
      links: measurement.links,
      truncated: measurement.truncated,
      measuredAt: now,
    });
  }
  return collected;
}
