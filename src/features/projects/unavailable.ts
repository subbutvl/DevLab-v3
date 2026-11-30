import type { Project } from "@/core/types";

/** Why a project's folder can't be opened, or null if it can. Rust checks this as well. */
export function whyUnavailable(project: Project): string | null {
  if (project.rootId === null) return "Its scan root was removed";
  return project.missing ? "Its folder is missing. Refresh to check again" : null;
}
