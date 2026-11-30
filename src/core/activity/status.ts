import { z } from "zod";

/** Status from the last activity (docs/ARCHITECTURE.md → Activity and status). */

export const PROJECT_STATUSES = ["active", "recent", "dormant", "stale"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const MAX_THRESHOLD_DAYS = 3650;

/** A project is "active" for fewer than `active` days after its last activity, and so on. */
export interface StatusThresholds {
  active: number;
  recent: number;
  dormant: number;
}

export interface ActivitySettings {
  thresholds: StatusThresholds;
  /** Refresh on start and when the window regains focus. */
  backgroundRefresh: boolean;
}

export const DEFAULT_ACTIVITY_SETTINGS: ActivitySettings = {
  thresholds: { active: 7, recent: 30, dormant: 180 },
  backgroundRefresh: true,
};

/** Returns a message for the user, or null if the thresholds are valid. */
export function validateThresholds({ active, recent, dormant }: StatusThresholds): string | null {
  const isValid = (days: number) =>
    Number.isInteger(days) && days >= 1 && days <= MAX_THRESHOLD_DAYS;
  if (![active, recent, dormant].every(isValid)) {
    return `Use whole numbers from 1 to ${String(MAX_THRESHOLD_DAYS)}.`;
  }
  if (active >= recent || recent >= dormant) {
    return "Each number must be larger than the one before it.";
  }
  return null;
}

/** Saved settings. Damaged parts fall back to their defaults. */
export const activitySettingsSchema = z.object({
  thresholds: z
    .object({ active: z.number(), recent: z.number(), dormant: z.number() })
    .refine((thresholds) => validateThresholds(thresholds) === null)
    .catch(DEFAULT_ACTIVITY_SETTINGS.thresholds),
  backgroundRefresh: z.boolean().catch(DEFAULT_ACTIVITY_SETTINGS.backgroundRefresh),
});

const DAY_MS = 86_400_000;

/** Null when the last activity isn't known yet. */
export function statusFor(
  lastActivityAt: string | null,
  thresholds: StatusThresholds,
  now: Date,
): ProjectStatus | null {
  if (lastActivityAt === null) return null;
  const days = (now.getTime() - new Date(lastActivityAt).getTime()) / DAY_MS;
  if (Number.isNaN(days)) return null;
  if (days < thresholds.active) return "active"; // also when the clock is behind the commit
  if (days < thresholds.recent) return "recent";
  if (days < thresholds.dormant) return "dormant";
  return "stale";
}
