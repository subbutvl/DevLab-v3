import { getDb } from "@/db";
import { importProjects, type ImportItem } from "@/db/projects";
import {
  detachScanRoot,
  listScanRoots,
  setScanRootDepth,
  syncScanRoots,
  type ScanRootWithCount,
} from "@/db/scanRoots";
import { addRoot, listRoots, removeRoot } from "@/lib/ipc/roots";

const now = () => new Date().toISOString();

/** The Rust allowlist, mirrored into SQLite, with project counts. */
export async function fetchScanRoots(): Promise<ScanRootWithCount[]> {
  const db = await getDb();
  await syncScanRoots(db, listRoots, now());
  return listScanRoots(db);
}

/** Opens the native picker. Resolves to false if the user cancelled. */
export async function addScanRoot(): Promise<boolean> {
  return (await addRoot()) !== null;
}

/** Removes a root from the allowlist; its projects are kept (root removed) or removed. */
export async function removeScanRoot(id: string, removeProjects: boolean): Promise<void> {
  await detachScanRoot(await getDb(), id, { removeProjects, revoke: () => removeRoot(id) });
}

export async function changeScanRootDepth(id: string, maxDepth: number): Promise<void> {
  await setScanRootDepth(await getDb(), id, maxDepth);
}

export async function importReviewed(items: ImportItem[]): Promise<number> {
  return importProjects(await getDb(), items, now());
}
