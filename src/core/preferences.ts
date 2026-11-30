import { z } from "zod";

/** Settings for imports, dates, apps and scanning (SPEC-phase-1.md §10). */

export const DATE_FORMATS = ["relative", "absolute"] as const;
export type DateFormat = (typeof DATE_FORMATS)[number];

/** Damaged parts fall back to their defaults. */
export const preferencesSchema = z.object({
  dateFormat: z.enum(DATE_FORMATS).catch("relative"),
  /** Null, or a workspace that no longer exists = chosen automatically. */
  defaultWorkspaceId: z.string().nullable().catch(null),
  /** Null, or an app that isn't installed = the first one found. */
  defaultEditorId: z.string().nullable().catch(null),
  defaultTerminalId: z.string().nullable().catch(null),
  /** Folder names to skip while scanning, besides the built-in ones. May contain "*". */
  ignorePatterns: z
    .array(z.string())
    .refine((patterns) => validateIgnorePatterns(patterns) === null)
    .catch([]),
});

export type Preferences = z.output<typeof preferencesSchema>;

export const DEFAULT_PREFERENCES: Preferences = {
  dateFormat: "relative",
  defaultWorkspaceId: null,
  defaultEditorId: null,
  defaultTerminalId: null,
  ignorePatterns: [],
};

/** Rust allows 256 in total, including the providers' own folders. */
export const MAX_IGNORE_PATTERNS = 100;
const MAX_PATTERN_LENGTH = 100;

/**
 * Returns a message for the user, or null if the patterns are valid. Same rules as
 * `SkipDirs` in Rust, where one bad pattern would make every scan fail.
 */
export function validateIgnorePatterns(patterns: readonly string[]): string | null {
  if (patterns.length > MAX_IGNORE_PATTERNS) {
    return `Use at most ${String(MAX_IGNORE_PATTERNS)} patterns.`;
  }
  for (const pattern of patterns) {
    if (/[\\/]/.test(pattern) || pattern === "..") {
      return `"${pattern}": use folder names only, without slashes.`;
    }
    if (/^\**$/.test(pattern)) return `"${pattern}" would skip every folder.`;
    if (pattern.length > MAX_PATTERN_LENGTH) {
      return `Use at most ${String(MAX_PATTERN_LENGTH)} characters per pattern.`;
    }
  }
  return null;
}
