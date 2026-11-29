import { getDb } from "@/db";
import { importProjects, type ImportItem } from "@/db/projects";
import {
  detachScanRoot,
  listScanRoots,
  syncScanRoots,
  type ScanRootWithCount,
} from "@/db/scanRoots";
import { ensureDefaultWorkspace, listWorkspaces, type WorkspaceWithCount } from "@/db/workspaces";
import { addRoot, listRoots, removeRoot } from "@/lib/ipc/roots";

const now = () => new Date().toISOString();

/** The Rust allowlist, mirrored into SQLite, with project counts. */
export async function fetchScanRoots(): Promise<ScanRootWithCount[]> {
  const allowed = await listRoots();
  const db = await getDb();
  await syncScanRoots(db, allowed, now());
  return listScanRoots(db);
}

/** Opens the native picker. Resolves to false if the user cancelled. */
export async function addScanRoot(): Promise<boolean> {
  return (await addRoot()) !== null;
}

/** Removes a root from the allowlist; its projects are kept (root removed) or removed. */
export async function removeScanRoot(id: string, removeProjects: boolean): Promise<void> {
  await removeRoot(id);
  await detachScanRoot(await getDb(), id, { removeProjects });
}

/** Workspaces to import into; creates "Personal" on first use. */
export async function fetchImportTargets(): Promise<WorkspaceWithCount[]> {
  const db = await getDb();
  await ensureDefaultWorkspace(db, now());
  return listWorkspaces(db);
}

export async function importReviewed(items: ImportItem[]): Promise<number> {
  return importProjects(await getDb(), items, now());
}
