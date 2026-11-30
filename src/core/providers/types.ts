import type { StackId, StackInfo } from "../types";

export interface DetectContext {
  /** Absolute path of the project folder. */
  projectPath: string;
  /** Marker files the scanner found, relative with `/` (e.g. "frontend/package.json"). */
  markersFound: string[];
  /** Reads a small text file relative to the project. Null if it doesn't exist. */
  readText(relPath: string): Promise<string | null>;
  /** Whether a file or folder exists, relative to the project. */
  exists(relPath: string): Promise<boolean>;
}

export interface StackProvider {
  id: StackId;
  displayName: string;
  /** Higher sorts first; decides the primary stack (tauri > dotnet > node). */
  priority: number;
  /**
   * Sent to the Rust scanner: file names, `*` globs on names, or relative paths
   * (`src-tauri/tauri.conf.json`). Any match makes a folder a project.
   */
  markers: string[];
  /** Build-output folders, relative to each stack root. Skipped while scanning. */
  artifactDirs: string[];
  /** Icon for a detected stack: the base name of a pair in public/stack-icons/. */
  iconFor(stack: StackInfo): string;
  /** Details for every stack of this kind in the project, or null if there are none. */
  detect(ctx: DetectContext): Promise<StackInfo[] | null>;
}
