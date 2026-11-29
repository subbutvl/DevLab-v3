import { z } from "zod";
import type { Workspace } from "@/core/types";
import {
  DEFAULT_WORKSPACE_NAME,
  validateWorkspaceName,
  type WorkspaceColor,
} from "@/core/workspaces";
import type { SqlClient } from "./client";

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

export async function createWorkspace(
  db: SqlClient,
  input: { name: string; color: WorkspaceColor },
  now: string,
): Promise<Workspace> {
  const problem = validateWorkspaceName(input.name);
  if (problem) throw new Error(problem);
  const name = input.name.trim();

  const existing = z
    .array(z.object({ id: z.string() }))
    .parse(await db.select("SELECT id FROM workspaces WHERE name = $1 COLLATE NOCASE", [name]));
  if (existing.length > 0) throw new Error(`A workspace named "${name}" already exists.`);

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

/** The "Personal" workspace, created on first use (SPEC-phase-1.md §2). */
export async function ensureDefaultWorkspace(db: SqlClient, now: string): Promise<Workspace> {
  const found = (await listWorkspaces(db)).find(
    (workspace) => workspace.name.toLowerCase() === DEFAULT_WORKSPACE_NAME.toLowerCase(),
  );
  if (found) return found;
  return createWorkspace(db, { name: DEFAULT_WORKSPACE_NAME, color: "slate" }, now);
}
