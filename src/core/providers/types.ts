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
  /** The runtimes the stack asks for, with when their support ends (SPEC-phase-7.md §9). */
  runtimes(stack: StackInfo): RuntimeUse[];
  /** How its packages are checked against a registry (ADR-0014), or why they can't be. */
  dependencyCheck(stack: StackInfo): DependencyCheck | { unsupported: string };
  /** Its build and test commands, which Rust has (ADR-0015), or why it has none. */
  runCommands(stack: StackInfo): RunSupport;
}

export type RunKind = "build" | "test";

export type RunSupport =
  /** `tool` is sent to Rust; `kinds` are the commands this stack has. */
  { tool: string; kinds: RunKind[] } | { unsupported: string };

export interface RuntimeUse {
  /** Such as "Node.js 20". */
  label: string;
  /** The day support ends (ISO date), or null if DevLab doesn't know this version. */
  supportEnds: string | null;
}

export type Severity = "low" | "moderate" | "high" | "critical" | "unknown";

export interface OutdatedPackage {
  name: string;
  /** Null if it isn't installed. */
  current: string | null;
  /** The newest version that the project's range allows, if the tool says. */
  wanted: string | null;
  latest: string;
  /** Null if the tool doesn't say. */
  dev: boolean | null;
  /** The latest is a new major version. */
  major: boolean;
}

export interface Advisory {
  title: string;
  url: string | null;
}

export interface VulnerablePackage {
  name: string;
  version: string | null;
  severity: Severity;
  /** Whether the project names it itself. Null if the tool doesn't say. */
  direct: boolean | null;
  advisories: Advisory[];
}

export type DependencyReport =
  | { ok: true; outdated: OutdatedPackage[]; vulnerable: VulnerablePackage[] }
  | { ok: false; message: string; detail: string | null };

/** What one command wrote, from Rust. */
export interface ToolOutput {
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

/** A check that Rust runs: two commands, for outdated and for vulnerable packages. */
export interface DependencyCheck {
  /** Sent to Rust, which has the commands for it. */
  tool: string;
  /** The program, for the confirmation. */
  program: string;
  /** Exactly what runs, for the confirmation. */
  commands: readonly [string, string];
  /** The registry it asks, for the confirmation. */
  registry: string;
  read(outdated: ToolOutput, vulnerable: ToolOutput): DependencyReport;
}
