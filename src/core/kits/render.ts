/**
 * Placeholders in library files (SPEC-phase-3.md §6). The values come from projects, which
 * can be downloaded, so they are untrusted text.
 */

export const PLACEHOLDERS = ["project.name", "project.stack", "project.description"] as const;
export type Placeholder = (typeof PLACEHOLDERS)[number];
export type PlaceholderValues = Readonly<Record<Placeholder, string>>;

const MAX_VALUE_CHARS = 500;
const ANY = /\{\{\s*([A-Za-z0-9_.-]{1,60})\s*\}\}/g;

/** One line without control or invisible characters, so it can't look like more content. */
export function cleanValue(value: string): string {
  const line = value
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ")
    .replace(/\p{Cf}/gu, "")
    .replace(/ {2,}/g, " ")
    .trim();
  return Array.from(line).slice(0, MAX_VALUE_CHARS).join("");
}

/**
 * Only Markdown and rules files are rendered. In settings files, a value with quotes could
 * change other settings, such as the command of an MCP server.
 */
export function canRender(path: string): boolean {
  return /\.(md|markdown|mdc)$/i.test(path) || /(^|\/)\.(cursorrules|windsurfrules)$/i.test(path);
}

export interface Rendered {
  text: string;
  /** Placeholders that stay in the text: unknown ones, or all of them in settings files. */
  left: string[];
}

/** Replaces each placeholder once, as plain text: a value is never rendered itself. */
export function render(text: string, path: string, values: PlaceholderValues): Rendered {
  const allowed = canRender(path);
  const left = new Set<string>();
  const result = text.replace(ANY, (match, name: string) => {
    const known = PLACEHOLDERS.find((placeholder) => placeholder === name);
    if (allowed && known !== undefined) return cleanValue(values[known]);
    left.add(match);
    return match;
  });
  return { text: result, left: [...left] };
}
