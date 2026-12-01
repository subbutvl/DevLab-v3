import { validateFileName } from "../files/names";

/**
 * Rules for new projects (SPEC-phase-4.md §3). The name has the same rules as `check_name`
 * in src-tauri/src/scaffold/create.rs, which decides; this only shows problems earlier.
 */

const MAX_NAME = 50;

/** Returns an error message, or null if the name can be used. */
export function projectNameProblem(name: string): string | null {
  if (name === "") return "Enter a name.";
  if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(name)) {
    return "Use lower-case letters, digits and single dashes. Start with a letter, and don't end with a dash.";
  }
  if (name.length > MAX_NAME) return `Use at most ${String(MAX_NAME)} characters.`;
  return validateFileName(name); // names that Windows reserves, such as "con"
}

/** "apps\web/" becomes "apps/web". Rust checks that it exists in the scan root. */
export function normalizeFolder(folder: string): string {
  return folder.trim().replace(/\\/g, "/").replace(/\/+$/, "");
}

/** The wanted style if the template has it, or its first one. Null if it has none. */
export function styleFor(styles: readonly { id: string }[], wanted: string | null): string | null {
  return (styles.find(({ id }) => id === wanted) ?? styles[0])?.id ?? null;
}

/** A command as it's shown. It's never run from this text. */
export function showCommand(command: readonly string[]): string {
  return command.map((part) => (/^[\w./:\\@=*-]+$/.test(part) ? part : `"${part}"`)).join(" ");
}
