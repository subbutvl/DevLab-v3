import { z } from "zod";
import type { Workspace } from "@/core/types";
import {
  DEFAULT_WORKSPACE_NAME,
  validateWorkspaceName,
  type WorkspaceColor,
} from "@/core/workspaces";
import type { SqlClient } from "./client";
import { deleteSetting, settingKeys } from "./settings";
import { queueWrite } from "./writeQueue";

const workspaceRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  color: z.string(),
  sort_order: z.number(),
  created_at: z.string(),
  project_count: z.number(),
});

export interface WorkspaceWithCount extends Workspace {
  projectCount: number;
}

export interface WorkspaceInput {
  name: string;
  color: WorkspaceColor;
}

export async function listWorkspaces(db: SqlClient): Promise<WorkspaceWithCount[]> {
  const rows = z.array(workspaceRowSchema).parse(
    await db.select(`SELECT w.id, w.name, w.color, w.sort_order, w.created_at,
        (SELECT COUNT(*) FROM projects p WHERE p.workspace_id = w.id) AS project_count
      FROM workspaces w ORDER BY w.sort_order, w.name`),
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    color: row.color,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    projectCount: row.project_count,
  }));
}

/** Returns the trimmed name, or throws a message for the user. */
async function checkName(db: SqlClient, rawName: string, ownId: string | null): Promise<string> {
  const problem = validateWorkspaceName(rawName);
  if (problem) throw new Error(problem);
  const name = rawName.trim();
  const taken = await db.select(
    "SELECT id FROM workspaces WHERE name = $1 COLLATE NOCASE AND id <> $2",
    [name, ownId ?? ""],
  );
  if (taken.length > 0) throw new Error(`A workspace named "${name}" already exists.`);
  return name;
}

export async function createWorkspace(
  db: SqlClient,
  input: WorkspaceInput,
  now: string,
): Promise<Workspace> {
  const name = await checkName(db, input.name, null);
  const [{ next } = { next: 0 }] = z
    .array(z.object({ next: z.number() }))
    .parse(await db.select("SELECT COALESCE(MAX(sort_order) + 1, 0) AS next FROM workspaces"));

  const workspace: Workspace = {
    id: crypto.randomUUID(),
    name,
    color: input.color,
    sortOrder: next,
    createdAt: now,
  };
  await db.execute(
    "INSERT INTO workspaces (id, name, color, sort_order, created_at) VALUES ($1, $2, $3, $4, $5)",
    [workspace.id, workspace.name, workspace.color, workspace.sortOrder, workspace.createdAt],
  );
  return workspace;
}

/** Renames and recolors a workspace. */
export async function updateWorkspace(
  db: SqlClient,
  id: string,
  input: WorkspaceInput,
): Promise<void> {
  const name = await checkName(db, input.name, id);
  const { rowsAffected } = await db.execute(
    "UPDATE workspaces SET name = $1, color = $2 WHERE id = $3",
    [name, input.color, id],
  );
  if (rowsAffected === 0) throw new Error("This workspace no longer exists.");
}

/** Saves a new order in one statement, so it can't be applied halfway. */
export async function reorderWorkspaces(
  db: SqlClient,
  orderedIds: readonly string[],
): Promise<void> {
  if (orderedIds.length === 0) return;
  const cases = orderedIds
    .map((_, index) => `WHEN $${String(index + 1)} THEN ${String(index)}`)
    .join(" ");
  await db.execute(`UPDATE workspaces SET sort_order = CASE id ${cases} ELSE sort_order END`, [
    ...orderedIds,
  ]);
}

/**
 * Deletes a workspace after moving its projects to `targetId` (SPEC-phase-1.md §3). It
 * never deletes projects: the delete only runs once the workspace is empty, so stopping
 * between the two steps can't lose any. `targetId` may be null only for an empty workspace.
 */
export function deleteWorkspace(db: SqlClient, id: string, targetId: string | null): Promise<void> {
  return queueWrite(() => deleteWorkspaceNow(db, id, targetId));
}

async function deleteWorkspaceNow(
  db: SqlClient,
  id: string,
  targetId: string | null,
): Promise<void> {
  if (targetId === id) throw new Error("Choose a different workspace for the projects.");
  if (targetId !== null) {
    await db.execute(
      `UPDATE projects SET workspace_id = $1
       WHERE workspace_id = $2 AND EXISTS (SELECT 1 FROM workspaces WHERE id = $1)`,
      [targetId, id],
    );
  }
  const { rowsAffected } = await db.execute(
    `DELETE FROM workspaces
     WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM projects WHERE workspace_id = $1)`,
    [id],
  );
  if (rowsAffected === 0) {
    throw new Error("The workspace still has projects, or no longer exists. Nothing was deleted.");
  }
  await deleteSetting(db, settingKeys.projectView(id));
}

/**
 * Creates "Personal" when there are no workspaces at all (SPEC-phase-1.md §2). Once any
 * exists it creates nothing, so renaming or deleting "Personal" doesn't bring it back.
 * Returns "Personal" if it's there, otherwise the first workspace.
 */
export async function ensureDefaultWorkspace(db: SqlClient, now: string): Promise<Workspace> {
  const workspaces = await listWorkspaces(db);
  const personal = workspaces.find(
    (workspace) => workspace.name.toLowerCase() === DEFAULT_WORKSPACE_NAME.toLowerCase(),
  );
  return (
    personal ??
    workspaces[0] ??
    createWorkspace(db, { name: DEFAULT_WORKSPACE_NAME, color: "slate" }, now)
  );
}
