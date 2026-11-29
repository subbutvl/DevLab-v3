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

/**
 * A project as detected by a scan, before it is imported. The database adds id,
 * workspace, git summary, activity and user fields (M4, M6).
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

/**
 * An imported project. Git summary, activity and status are added in M6; tags in M8.
 * (docs/ARCHITECTURE.md → Core concepts and data model)
 */
export interface Project {
  id: string;
  path: string;
  name: string;
  /** Null once the project's scan root was removed ("root removed"). */
  rootId: string | null;
  workspaceId: string;
  description: string;
  stacks: StackInfo[];
  primaryStack: StackId | null;
  hasGit: boolean;
  dirModifiedAt: string | null;
  artifacts: ArtifactDir[];
  favorite: boolean;
  pinned: boolean;
  notes: string;
  /** The folder is gone from disk; never removed automatically. */
  missing: boolean;
  /** Part of the most recent import into its workspace. */
  isNew: boolean;
  addedAt: string;
  scannedAt: string;
}
