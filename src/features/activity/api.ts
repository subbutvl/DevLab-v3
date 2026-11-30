import { readActivities } from "@/core/activity/read";
import {
  activitySettingsSchema,
  DEFAULT_ACTIVITY_SETTINGS,
  type ActivitySettings,
} from "@/core/activity/status";
import { scanFilters } from "@/core/scanning/pipeline";
import { getDb } from "@/db";
import { listProjects, saveActivities } from "@/db/projects";
import { getSetting, loadPreferences, settingKeys } from "@/db/settings";
import { createActivityIO } from "@/lib/ipc/activityIO";
import { getGitVersion } from "@/lib/ipc/git";

export async function fetchActivitySettings(): Promise<ActivitySettings> {
  return getSetting(
    await getDb(),
    settingKeys.activity,
    activitySettingsSchema,
    DEFAULT_ACTIVITY_SETTINGS,
  );
}

export interface RefreshAllOptions {
  onProgress: (done: number, total: number) => void;
  shouldStop: () => boolean;
}

/**
 * Reads git and activity for every project and stores the results. Projects whose scan
 * root was removed are left alone, because DevLab may no longer read them. Returns the
 * first unexpected error, if there was one; the other projects are still updated.
 */
export async function refreshAll({
  onProgress,
  shouldStop,
}: RefreshAllOptions): Promise<string | null> {
  const db = await getDb();
  const projects = (await listProjects(db)).filter((project) => project.rootId !== null);
  if (projects.length === 0) return null;

  const gitInstalled = (await getGitVersion()) !== null;
  const { skipDirs } = scanFilters(undefined, (await loadPreferences(db)).ignorePatterns);
  onProgress(0, projects.length);
  const results = await readActivities(projects, createActivityIO(gitInstalled, skipDirs), {
    onProgress,
    shouldStop,
  });
  await saveActivities(db, results);

  const failed = results.find((result) => result.kind === "skipped" && result.error !== null);
  return failed?.kind === "skipped" ? `${failed.project.name}: ${failed.error ?? ""}` : null;
}
