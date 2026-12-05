/** Domain types (docs/ARCHITECTURE.md → Core concepts and data model). */

/** Extend by adding a provider under src/core/providers/<stack>/. */
export type StackId = "node" | "dotnet" | "tauri";

export interface Dependency {
  name: string;
  version: string;
  dev: boolean;
}

export interface StackInfo {
  stack: StackId;
  /** Folder of this stack relative to the project, with `/` separators ("" = project root). */
  root: string;
  /** "React", "Next.js", "ASP.NET Core", "Tauri"… */
  framework: string | null;
  /** "TypeScript", "C#", "Rust"… */
  language: string;
  /** npm | pnpm | yarn | bun | nuget | cargo */
  packageManager: string | null;
  /** package.json name, csproj AssemblyName, Cargo package name… */
  manifestName: string | null;
  /** Description from the manifest; fallback for the project description. */
  manifestDescription: string | null;
  /** Manifest or framework version (package.json version, Tauri crate version). */
  version: string | null;
  /** .NET target framework(s), e.g. "net8.0" or "net8.0;net9.0". */
  targetFramework: string | null;
  /** The runtime version that the project asks for, as written, such as in `.nvmrc`. */
  runtimeVersion: string | null;
  /** One stack that manages several packages (npm/pnpm workspaces…). */
  monorepo: boolean;
  scripts: Record<string, string>;
  dependencies: Dependency[];
}

/** A build-output folder that exists on disk, e.g. node_modules or bin. */
export interface ArtifactDir {
  name: string;
  /** Relative to the project, `/` separators. */
  path: string;
  stack: StackId;
}

/** What the Rust scanner reports for one folder (mirrors src/lib/ipc/scan.ts). */
export interface ScanCandidate {
  rootId: string;
  path: string;
  markersFound: string[];
  hasGit: boolean;
  dirModifiedAt: string | null;
}

export interface DetectionError {
  stack: StackId;
  message: string;
}

/** Read-only git summary (SPEC-phase-1.md §8). */
export interface GitSummary {
  /** Null when HEAD is detached. */
  branch: string | null;
  detached: boolean;
  /** Null when there are no commits yet. */
  lastCommitAt: string | null;
  lastCommitMessage: string | null;
  /** Tracked files with changes, including conflicts. */
  dirtyCount: number;
  untrackedCount: number;
  /** The "origin" URL; Rust has removed any credentials. */
  remoteUrl: string | null;
  ahead: number;
  behind: number;
  /**
   * Commits on a local branch or HEAD that no remote has, up to 1000. Null if git couldn't
   * count them, or the summary is from before DevLab read them (SPEC-phase-7.md §7).
   */
  unpushedCount: number | null;
  /** Null if the summary is from before DevLab read it. */
  stashCount: number | null;
}

/** Git and activity of a project when it was last read. */
export interface ProjectActivity {
  hasGit: boolean;
  /** Null if it isn't a repository, hasn't been read yet, or couldn't be read. */
  git: GitSummary | null;
  /** Why git couldn't be read. */
  gitError: string | null;
  lastActivityAt: string | null;
  activitySource: "git" | "files" | null;
}

/**
 * A project as detected by a scan, before it is imported. The database adds the id,
 * workspace and user fields.
 */
export interface ProjectDraft {
  rootId: string;
  /** Absolute path as reported by the scanner. */
  path: string;
  /** Folder name. */
  name: string;
  /** README summary → primary stack's manifest description → "". */
  description: string;
  /** Ordered by importance; empty for folders with no known stack ("Other"). */
  stacks: StackInfo[];
  primaryStack: StackId | null;
  hasGit: boolean;
  dirModifiedAt: string | null;
  artifacts: ArtifactDir[];
  /** Providers that failed on this project; the project is still listed. */
  detectionErrors: DetectionError[];
  /** Only read for new projects; known ones are refreshed after the scan. */
  activity: ProjectActivity | null;
}

export interface Workspace {
  id: string;
  name: string;
  /** One of WORKSPACE_COLORS (src/core/workspaces.ts). */
  color: string;
  sortOrder: number;
  createdAt: string;
}

/** Scan-root metadata kept in SQLite (the allowlist itself lives in Rust's roots.json). */
export interface ScanRoot {
  id: string;
  path: string;
  maxDepth: number;
  lastScannedAt: string | null;
  addedAt: string;
}

/** How a project was archived (SPEC-phase-7.md §8). */
export interface ProjectArchive {
  kind: "marked" | "moved" | "zipped";
  /** The zip, for a zipped project. A moved one has its new `path`. */
  zipPath: string | null;
  archivedAt: string;
}

/**
 * An imported project. Its status is worked out from `lastActivityAt` when shown
 * (core/activity/status.ts).
 * (docs/ARCHITECTURE.md → Core concepts and data model)
 */
export interface Project extends ProjectActivity {
  id: string;
  path: string;
  name: string;
  /** Null once the project's scan root was removed ("root removed"). */
  rootId: string | null;
  workspaceId: string;
  description: string;
  stacks: StackInfo[];
  primaryStack: StackId | null;
  dirModifiedAt: string | null;
  artifacts: ArtifactDir[];
  favorite: boolean;
  pinned: boolean;
  notes: string;
  tags: string[];
  /** Last opened in an editor, a terminal or its details page. */
  lastOpenedAt: string | null;
  /** Chosen with "Open with…"; null = the default editor. */
  editorId: string | null;
  /** The folder is gone from disk; never removed automatically. */
  missing: boolean;
  /** Null unless the user archived it. */
  archive: ProjectArchive | null;
  /** Part of the most recent import into its workspace. */
  isNew: boolean;
  addedAt: string;
  scannedAt: string;
}
