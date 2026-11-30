/** Display formatting. Data stays ISO 8601; only the UI formats (AGENTS.md). */

const UNITS: readonly [limitSeconds: number, divisor: number, suffix: string][] = [
  [60, 1, "s"],
  [3_600, 60, "m"],
  [86_400, 3_600, "h"],
  [86_400 * 30, 86_400, "d"],
  [86_400 * 365, 86_400 * 30, "mo"],
];

/** "just now", "5m ago", "3h ago", "4d ago", "2mo ago", "1y ago". */
export function formatRelativeTime(iso: string | null, now: Date = new Date()): string {
  if (!iso) return "—";
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return "—";
  const seconds = Math.round((now.getTime() - then.getTime()) / 1000);
  if (seconds < 45) return "just now";
  for (const [limit, divisor, suffix] of UNITS) {
    if (seconds < limit)
      return `${String(Math.max(1, Math.floor(seconds / divisor)))}${suffix} ago`;
  }
  return `${String(Math.floor(seconds / (86_400 * 365)))}y ago`;
}

/** Locale date and time, e.g. "Feb 1, 2026, 10:00 AM". */
export function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** Locale date, e.g. "Feb 1, 2026". */
export function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, { dateStyle: "medium" });
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${String(count)} ${count === 1 ? singular : plural}`;
}
