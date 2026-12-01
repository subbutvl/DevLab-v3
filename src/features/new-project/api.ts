import { detectProject, scanFilters } from "@/core/scanning/pipeline";
import { getDb } from "@/db";
import { importProjects, listProjects } from "@/db/projects";
import type { Project } from "@/core/types";
import { loadPreferences } from "@/db/settings";
import { withFolderErrors } from "@/lib/ipc/activityIO";
import { inspectProject } from "@/lib/ipc/project";
import { createScanIO } from "@/lib/ipc/scanIO";

export interface CreatedProject {
  path: string;
  rootId: string;
  workspaceId: string;
}

/**
 * Detects and imports a new project, the same way as a scan. Returns it. Trying again
 * after an error is safe, because a known path is skipped.
 */
export async function importCreated(project: CreatedProject): Promise<Project> {
  const { path, rootId, workspaceId } = project;
  const db = await getDb();
  const { ignorePatterns } = await loadPreferences(db);
  const facts = await withFolderErrors(
    inspectProject(path, scanFilters(undefined, ignorePatterns)),
  );
  const draft = await detectProject({ rootId, path, ...facts }, createScanIO());
  await importProjects(db, [{ draft, workspaceId }], new Date().toISOString());
  const imported = (await listProjects(db)).find((item) => item.path === draft.path);
  if (!imported) throw new Error("DevLab couldn't find the new project in its list.");
  return imported;
}
