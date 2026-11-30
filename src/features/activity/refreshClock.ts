/** Automatic refreshes run at most this often (SPEC-phase-1.md §6). */
export const MIN_INTERVAL_MS = 5 * 60_000;

/** When the last refresh started. Kept outside React, so reopening the shell doesn't reset it. */
export const refreshClock = { lastStart: -Infinity };
