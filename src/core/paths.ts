/**
 * Small path helpers for pure code. Absolute paths come from the OS (`C:\x` or `/x`);
 * relative paths inside a project always use `/`.
 */

function separatorOf(absolute: string): "\\" | "/" {
  return absolute.includes("\\") && !absolute.includes("/") ? "\\" : "/";
}

/** Joins a `/`-separated relative path onto an absolute OS path. */
export function joinPath(absolute: string, relative: string): string {
  if (relative === "") return absolute;
  const separator = separatorOf(absolute);
  const base = absolute.endsWith(separator) ? absolute.slice(0, -1) : absolute;
  return `${base}${separator}${relative.split("/").join(separator)}`;
}

/** Last segment of an absolute OS path or a relative path. */
export function basename(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  const index = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  return index === -1 ? trimmed : trimmed.slice(index + 1);
}

/** Folder part of a relative path: "a/b/c.json" → "a/b", "c.json" → "". */
export function relDirname(relative: string): string {
  const index = relative.lastIndexOf("/");
  return index === -1 ? "" : relative.slice(0, index);
}

/** Joins relative segments, skipping empty ones: ("", "x") → "x", ("a", "x") → "a/x". */
export function relJoin(...parts: string[]): string {
  return parts.filter((part) => part !== "").join("/");
}

/**
 * Normalizes a relative path (`\` → `/`, resolves `.` and `..`). Returns null if the
 * path is absolute or climbs out of its base.
 */
export function normalizeRel(relative: string): string | null {
  const parts = relative.replaceAll("\\", "/").split("/");
  if (relative.startsWith("/") || /^[a-zA-Z]:/.test(relative)) return null;
  const out: string[] = [];
  for (const part of parts) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (out.length === 0) return null;
      out.pop();
    } else {
      out.push(part);
    }
  }
  return out.join("/");
}

/**
 * `path` relative to `base` with `/` separators, or null if it isn't inside `base`.
 * Compares case-insensitively (Windows and macOS file systems).
 */
export function relativeTo(path: string, base: string): string | null {
  const norm = (p: string) => p.replaceAll("\\", "/").replace(/\/+$/, "");
  const [target, root] = [norm(path), norm(base)];
  if (target.toLowerCase() === root.toLowerCase()) return "";
  const prefix = `${root}/`;
  if (!target.toLowerCase().startsWith(prefix.toLowerCase())) return null;
  return target.slice(prefix.length);
}
