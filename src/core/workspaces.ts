/** Workspace rules (SPEC-phase-1.md §3). */

/** The eight swatches; the UI maps each to its -500 shade. */
export const WORKSPACE_COLORS = [
  "slate",
  "blue",
  "violet",
  "pink",
  "red",
  "amber",
  "green",
  "teal",
] as const;

export type WorkspaceColor = (typeof WORKSPACE_COLORS)[number];

/** Created automatically as the first import target (SPEC-phase-1.md §2). */
export const DEFAULT_WORKSPACE_NAME = "Personal";

export const WORKSPACE_NAME_MAX = 40;

export function isWorkspaceColor(value: string): value is WorkspaceColor {
  return (WORKSPACE_COLORS as readonly string[]).includes(value);
}

/** Returns an error message, or null if the name is valid. Uniqueness is checked by the database. */
export function validateWorkspaceName(name: string): string | null {
  const trimmed = name.trim();
  if (trimmed.length === 0) return "Enter a name.";
  if (trimmed.length > WORKSPACE_NAME_MAX) return `Use at most ${WORKSPACE_NAME_MAX} characters.`;
  return null;
}

/** Where imports go unless the user picks another one: their choice, "Personal", the first. */
export function defaultImportWorkspace<T extends { id: string; name: string }>(
  workspaces: readonly T[],
  preferredId: string | null,
): T | undefined {
  return (
    workspaces.find((workspace) => workspace.id === preferredId) ??
    workspaces.find(
      (workspace) => workspace.name.toLowerCase() === DEFAULT_WORKSPACE_NAME.toLowerCase(),
    ) ??
    workspaces[0]
  );
}
