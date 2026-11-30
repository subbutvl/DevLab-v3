/** Editors and terminals (SPEC-phase-1.md §9). Rust finds and starts them. */

export type AppKind = "editor" | "terminal";

export interface LaunchApp {
  id: string;
  label: string;
  kind: AppKind;
  custom: boolean;
  installed: boolean;
  /** For display only; null if it isn't installed. */
  command: string | null;
}

/**
 * The first preferred app that is installed, otherwise the first installed one. Null if
 * there is none. Preferences can be out of date: the app may have been removed.
 */
export function resolveApp(
  apps: readonly LaunchApp[],
  kind: AppKind,
  preferred: readonly (string | null)[],
): LaunchApp | null {
  const installed = apps.filter((app) => app.kind === kind && app.installed);
  for (const id of preferred) {
    const app = installed.find((candidate) => candidate.id === id);
    if (app) return app;
  }
  return installed[0] ?? null;
}

/** One entry per line, trimmed. Empty lines are left out. */
export function parseLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
}
