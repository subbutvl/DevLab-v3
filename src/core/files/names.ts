/**
 * Rules for new file and folder names (SPEC-phase-2.md §3). The same as `check_name` in
 * src-tauri/src/file_edits.rs, which decides; this only shows problems earlier.
 */

export const FILE_NAME_MAX = 120;

const RESERVED = /^(con|prn|aux|nul|conin\$|conout\$|(com|lpt)[0-9¹²³])$/i;

/** Returns an error message, or null if the name works on both Windows and macOS. */
export function validateFileName(name: string): string | null {
  if (name === "" || name === "." || name === "..") return "Enter a name.";
  if (Array.from(name).length > FILE_NAME_MAX) return `Use at most ${FILE_NAME_MAX} characters.`;
  if (/[<>:"/\\|?*\p{Cc}]/u.test(name)) return "Names can't contain < > : \" / \\ | ? *";
  if (/^ |[. ]$/.test(name)) {
    return "Names can't start with a space, or end with a space or a dot.";
  }
  const base = (name.split(".")[0] ?? "").trimEnd();
  if (RESERVED.test(base)) return "Windows doesn't allow this name.";
  if (/^(\.git|git~\d+)$/i.test(name)) return "DevLab doesn't change git's own files.";
  return null;
}

/** Whether `path` is `parent` or inside it. */
export function isAtOrInside(path: string, parent: string): boolean {
  return parent === "" || path === parent || path.startsWith(`${parent}/`);
}

/** Where `path` is after `from` was renamed to `to`. */
export function afterRename(path: string, from: string, to: string): string {
  return isAtOrInside(path, from) ? to + path.slice(from.length) : path;
}
