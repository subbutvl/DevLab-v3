import type { DependencyReport, Severity, ToolOutput } from "./types";

/** Helpers for providers that read a package tool's output (SPEC-phase-7.md §9). */

/** The major version of "1.2.3", "v18" or "^20.1"; null if there's none. */
export function majorOf(version: string | null): number | null {
  const match = version === null ? null : /^\D*(\d+)/.exec(version);
  return match?.[1] === undefined ? null : Number(match[1]);
}

/** The latest version is a new major version. A 0.x version counts its minor. */
export function isMajorUpdate(from: string | null, latest: string): boolean {
  const a = majorOf(from);
  const b = majorOf(latest);
  if (a === null || b === null) return false;
  if (a === 0 && b === 0) return minorOf(from) !== minorOf(latest);
  return b > a;
}

function minorOf(version: string | null): number | null {
  const match = version === null ? null : /^\D*\d+\.(\d+)/.exec(version);
  return match?.[1] === undefined ? null : Number(match[1]);
}

const SEVERITIES: Record<string, Severity> = {
  info: "low",
  low: "low",
  moderate: "moderate",
  medium: "moderate",
  high: "high",
  critical: "critical",
};

export function severityOf(text: unknown): Severity {
  return typeof text === "string" ? (SEVERITIES[text.toLowerCase()] ?? "unknown") : "unknown";
}

/** JSON, or undefined. An empty output is undefined too. */
export function parseJson(text: string): unknown {
  const trimmed = text.trim();
  if (trimmed === "") return undefined;
  try {
    const value: unknown = JSON.parse(trimmed);
    return value;
  } catch {
    return undefined;
  }
}

const MAX_DETAIL = 4_000;

/** A failure with what the tool said, so the user sees why. */
export function toolFailed(message: string, output: ToolOutput): DependencyReport {
  const said = output.stderr.trim() || output.stdout.trim();
  const code = output.exitCode === null ? "It was stopped." : `It ended with ${output.exitCode}.`;
  return {
    ok: false,
    message,
    detail: said === "" ? code : `${said.slice(0, MAX_DETAIL)}\n${code}`,
  };
}
