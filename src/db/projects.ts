import { z } from "zod";
import type { ArtifactDir, ProjectDraft, Project, StackId, StackInfo } from "@/core/types";
import type { SqlClient, SqlValue } from "./client";
import { queueWrite } from "./writeQueue";

const stackIdSchema = z.enum(["node", "dotnet", "tauri"]) satisfies z.ZodType<StackId>;

/** JSON stored in a TEXT column, parsed with a fallback so one bad row can't break a list. */
function jsonColumn<T extends z.ZodType>(schema: T, fallback: z.output<T>) {
  return z.string().transform((text): z.output<T> => {
    try {
      const parsed = schema.safeParse(JSON.parse(text));
      return parsed.success ? parsed.data : fallback;
    } catch {
      return fallback;
    }
  });
}

const artifactSchema = z.object({ name: z.string(), path: z.string(), stack: stackIdSchema });
const dependencySchema = z.object({ name: z.string(), version: z.string(), dev: z.boolean() });

const projectRowSchema = z.object({
  id: z.string(),
  path: z.string(),
  root_id: z.string().nullable(),
  workspace_id: z.string(),
  name: z.string(),
  description: z.string(),
  primary_stack: stackIdSchema.nullable().catch(null),
  has_git: z.number(),
  dir_modified_at: z.string().nullable(),
  artifacts: jsonColumn(z.array(artifactSchema), []),
  favorite: z.number(),
  pinned: z.number(),
  notes: z.string(),
  missing: z.number(),
  is_new: z.number(),
  added_at: z.string(),
  scanned_at: z.string(),
});

const stackRowSchema = z.object({
  project_id: z.string(),
  stack: stackIdSchema,
  root: z.string(),
  framework: z.string().nullable(),
  language: z.string(),
  package_manager: z.string().nullable(),
  manifest_name: z.string().nullable(),
  manifest_description: z.string().nullable(),
  version: z.string().nullable(),
  target_framework: z.string().nullable(),
  monorepo: z.number(),
  scripts: jsonColumn(z.record(z.string(), z.string()), {}),
  dependencies: jsonColumn(z.array(dependencySchema), []),
});

function toStack(row: z.infer<typeof stackRowSchema>): StackInfo {
  return {
    stack: row.stack,
    root: row.root,
    framework: row.framework,
    language: row.language,
    packageManager: row.package_manager,
    manifestName: row.manifest_name,
    manifestDescription: row.manifest_description,
    version: row.version,
    targetFramework: row.target_framework,
    monorepo: row.monorepo === 1,
    scripts: row.scripts,
    dependencies: row.dependencies,
  };
}

export async function listProjects(db: SqlClient): Promise<Project[]> {
  const projects = z
    .array(projectRowSchema)
    .parse(await db.select("SELECT * FROM projects ORDER BY name"));
  const stacks = z
    .array(stackRowSchema)
    .parse(await db.select("SELECT * FROM project_stacks ORDER BY project_id, position"));

  const byProject = new Map<string, StackInfo[]>();
  for (const row of stacks) {
    const list = byProject.get(row.project_id) ?? [];
    list.push(toStack(row));
    byProject.set(row.project_id, list);
  }

  return projects.map((row) => ({
    id: row.id,
    path: row.path,
    name: row.name,
    rootId: row.root_id,
    workspaceId: row.workspace_id,
    description: row.description,
    stacks: byProject.get(row.id) ?? [],
    primaryStack: row.primary_stack,
    hasGit: row.has_git === 1,
    dirModifiedAt: row.dir_modified_at,
    artifacts: row.artifacts,
    favorite: row.favorite === 1,
    pinned: row.pinned === 1,
    notes: row.notes,
    missing: row.missing === 1,
    isNew: row.is_new === 1,
    addedAt: row.added_at,
    scannedAt: row.scanned_at,
  }));
}

async function writeStacks(db: SqlClient, projectId: string, stacks: StackInfo[]): Promise<void> {
  await db.execute("DELETE FROM project_stacks WHERE project_id = $1", [projectId]);
  for (const [position, stack] of stacks.entries()) {
    const values: SqlValue[] = [
      projectId,
      position,
      stack.stack,
      stack.root,
      stack.framework,
      stack.language,
      stack.packageManager,
      stack.manifestName,
      stack.manifestDescription,
      stack.version,
      stack.targetFramework,
      stack.monorepo ? 1 : 0,
      JSON.stringify(stack.scripts),
      JSON.stringify(stack.dependencies),
    ];
    await db.execute(
      `INSERT INTO project_stacks (project_id, position, stack, root, framework, language,
         package_manager, manifest_name, manifest_description, version, target_framework,
         monorepo, scripts, dependencies)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      values,
    );
  }
}

function artifactsJson(artifacts: ArtifactDir[]): string {
  return JSON.stringify(artifacts);
}

export interface ImportItem {
  draft: ProjectDraft;
  workspaceId: string;
}

/**
 * Imports reviewed drafts. Only the newly imported projects of each target workspace keep
 * the NEW badge. A path that is already known is skipped, so retrying a failed import is
 * safe (the steps are not one transaction; see migrate.ts).
 */
export function importProjects(
  db: SqlClient,
  items: readonly ImportItem[],
  now: string,
): Promise<number> {
  return queueWrite(() => importProjectsNow(db, items, now));
}

async function importProjectsNow(
  db: SqlClient,
  items: readonly ImportItem[],
  now: string,
): Promise<number> {
  const workspaces = new Set(items.map((item) => item.workspaceId));
  for (const workspaceId of workspaces) {
    await db.execute("UPDATE projects SET is_new = 0 WHERE workspace_id = $1", [workspaceId]);
  }

  let imported = 0;
  for (const { draft, workspaceId } of items) {
    const id = crypto.randomUUID();
    const { rowsAffected } = await db.execute(
      `INSERT INTO projects (id, path, root_id, workspace_id, name, description, primary_stack,
         has_git, dir_modified_at, artifacts, is_new, added_at, scanned_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 1, $11, $11)
       ON CONFLICT (path) DO NOTHING`,
      [
        id,
        draft.path,
        draft.rootId,
        workspaceId,
        draft.name,
        draft.description,
        draft.primaryStack,
        draft.hasGit ? 1 : 0,
        draft.dirModifiedAt,
        artifactsJson(draft.artifacts),
        now,
      ],
    );
    if (rowsAffected === 0) continue;
    await writeStacks(db, id, draft.stacks);
    imported += 1;
  }
  return imported;
}

export interface RescanResult {
  /** Drafts for folders DevLab doesn't know yet; shown for review. */
  newDrafts: ProjectDraft[];
  updated: number;
  /** Known projects in the scanned roots that weren't found. */
  missing: number;
}

/**
 * Applies a completed scan of `scannedRootIds` (SPEC-phase-1.md §6): known projects are
 * updated by path, projects in those roots that weren't found are marked missing, and new
 * folders are returned for review (never imported silently).
 */
export function applyRescan(
  db: SqlClient,
  drafts: readonly ProjectDraft[],
  scannedRootIds: readonly string[],
  now: string,
): Promise<RescanResult> {
  return queueWrite(() => applyRescanNow(db, drafts, scannedRootIds, now));
}

async function applyRescanNow(
  db: SqlClient,
  drafts: readonly ProjectDraft[],
  scannedRootIds: readonly string[],
  now: string,
): Promise<RescanResult> {
  const known = z
    .array(z.object({ id: z.string(), path: z.string(), root_id: z.string().nullable() }))
    .parse(await db.select("SELECT id, path, root_id FROM projects"));
  const knownByPath = new Map(known.map((row) => [row.path, row]));

  const newDrafts: ProjectDraft[] = [];
  const seen = new Set<string>();
  let updated = 0;

  for (const draft of drafts) {
    const existing = knownByPath.get(draft.path);
    if (!existing) {
      newDrafts.push(draft);
      continue;
    }
    seen.add(existing.id);
    await db.execute(
      `UPDATE projects SET name = $1, description = $2, primary_stack = $3, has_git = $4,
         dir_modified_at = $5, artifacts = $6, root_id = $7, missing = 0, scanned_at = $8
       WHERE id = $9`,
      [
        draft.name,
        draft.description,
        draft.primaryStack,
        draft.hasGit ? 1 : 0,
        draft.dirModifiedAt,
        artifactsJson(draft.artifacts),
        draft.rootId,
        now,
        existing.id,
      ],
    );
    await writeStacks(db, existing.id, draft.stacks);
    updated += 1;
  }

  const scanned = new Set(scannedRootIds);
  let missing = 0;
  for (const row of known) {
    if (row.root_id !== null && scanned.has(row.root_id) && !seen.has(row.id)) {
      await db.execute("UPDATE projects SET missing = 1 WHERE id = $1", [row.id]);
      missing += 1;
    }
  }

  return { newDrafts, updated, missing };
}

/** Keeps each statement well below SQLite's bound-parameter limit. */
const ID_CHUNK = 500;

function chunks(ids: readonly string[]): string[][] {
  const result: string[][] = [];
  for (let start = 0; start < ids.length; start += ID_CHUNK) {
    result.push(ids.slice(start, start + ID_CHUNK));
  }
  return result;
}

/** "$first, $first+1, …" for `count` values. */
function placeholders(count: number, first: number): string {
  return Array.from({ length: count }, (_, index) => `$${String(first + index)}`).join(", ");
}

/** Moves projects to another workspace. Folders on disk are not affected. */
export function moveProjects(
  db: SqlClient,
  ids: readonly string[],
  workspaceId: string,
): Promise<number> {
  return queueWrite(() => moveProjectsNow(db, ids, workspaceId));
}

async function moveProjectsNow(
  db: SqlClient,
  ids: readonly string[],
  workspaceId: string,
): Promise<number> {
  let moved = 0;
  for (const chunk of chunks(ids)) {
    const { rowsAffected } = await db.execute(
      `UPDATE projects SET workspace_id = $1
       WHERE EXISTS (SELECT 1 FROM workspaces WHERE id = $1)
         AND id IN (${placeholders(chunk.length, 2)})`,
      [workspaceId, ...chunk],
    );
    moved += rowsAffected;
  }
  if (ids.length > 0 && moved === 0) {
    throw new Error("The projects or the workspace no longer exist.");
  }
  return moved;
}

/** Removes projects from DevLab's list only. Folders on disk are never touched. */
export function removeProjects(db: SqlClient, ids: readonly string[]): Promise<number> {
  return queueWrite(() => removeProjectsNow(db, ids));
}

async function removeProjectsNow(db: SqlClient, ids: readonly string[]): Promise<number> {
  let removed = 0;
  for (const chunk of chunks(ids)) {
    const list = placeholders(chunk.length, 1);
    // Child rows first: the app's SQLite connection enforces foreign keys.
    await db.execute(`DELETE FROM project_stacks WHERE project_id IN (${list})`, chunk);
    await db.execute(`DELETE FROM project_tags WHERE project_id IN (${list})`, chunk);
    const { rowsAffected } = await db.execute(`DELETE FROM projects WHERE id IN (${list})`, chunk);
    removed += rowsAffected;
  }
  return removed;
}

/** Names of the projects in a workspace, for confirmations. */
export async function listProjectNames(db: SqlClient, workspaceId: string): Promise<string[]> {
  return z
    .array(z.object({ name: z.string() }))
    .parse(
      await db.select("SELECT name FROM projects WHERE workspace_id = $1 ORDER BY name", [
        workspaceId,
      ]),
    )
    .map((row) => row.name);
}
