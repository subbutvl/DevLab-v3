import type { ProjectStatus } from "@/core/activity/status";

export const STATUS_LABELS: Record<ProjectStatus, string> = {
  active: "Active",
  recent: "Recent",
  dormant: "Dormant",
  stale: "Stale",
};
