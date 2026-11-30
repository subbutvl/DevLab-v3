import type { Project } from "./types";

/** In each group. Rust allows up to 10. */
const MAX_TRAY_PROJECTS = 5;

export interface TrayProjects {
  pinned: { id: string; name: string }[];
  recent: { id: string; name: string }[];
}

/** Pinned projects by name, then the ones that were opened last. None is in both. */
export function trayProjects(
  projects: readonly Pick<Project, "id" | "name" | "pinned" | "lastOpenedAt">[],
): TrayProjects {
  const pick = ({ id, name }: { id: string; name: string }) => ({ id, name });
  const pinned = projects
    .filter((project) => project.pinned)
    .sort((a, b) => a.name.localeCompare(b.name));
  const recent = projects
    .filter((project) => !project.pinned && project.lastOpenedAt !== null)
    .sort((a, b) => (b.lastOpenedAt ?? "").localeCompare(a.lastOpenedAt ?? ""));
  return {
    pinned: pinned.slice(0, MAX_TRAY_PROJECTS).map(pick),
    recent: recent.slice(0, MAX_TRAY_PROJECTS).map(pick),
  };
}
