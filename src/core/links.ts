/** Links in README files and git remotes. Rust checks every link again before opening it. */

import { normalizeRel, relJoin } from "./paths";

export type MarkdownLink =
  | { kind: "web"; url: string }
  /** A heading in the same file. */
  | { kind: "heading"; slug: string }
  /** A file in the project, or something DevLab doesn't open. */
  | { kind: "other" };

function parseWebUrl(text: string): URL | null {
  // Without this check, "https:docs/a.md" would count as a web address.
  if (!/^https?:\/\//i.test(text)) return null;
  try {
    const url = new URL(text);
    return url.username === "" && url.password === "" ? url : null;
  } catch {
    return null;
  }
}

export function classifyLink(href: string): MarkdownLink {
  if (href.startsWith("#")) {
    try {
      return { kind: "heading", slug: decodeURIComponent(href.slice(1)).toLowerCase() };
    } catch {
      return { kind: "other" }; // broken % escapes
    }
  }
  const url = parseWebUrl(href);
  return url ? { kind: "web", url: url.href } : { kind: "other" };
}

/**
 * The file in the project that a link in `folder` points to, or null. Like on GitHub, a
 * leading `/` means the project folder. Rust checks the path again.
 */
export function resolveFileLink(href: string, folder: string): string | null {
  if (/^[a-z][a-z\d+.-]*:/i.test(href) || /^[\\/]{2}/.test(href)) return null;
  const [path = ""] = href.split(/[?#]/);
  if (path === "") return null;
  try {
    const decoded = decodeURIComponent(path);
    const target = decoded.startsWith("/") ? decoded.slice(1) : relJoin(folder, decoded);
    return normalizeRel(target) || null; // "" is the project itself
  } catch {
    return null; // broken % escapes
  }
}

/** The id GitHub gives a heading: "Getting started!" → "getting-started". */
export function headingSlug(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

/**
 * The web page of a git remote, or null if there isn't an obvious one. SSH remotes are
 * converted, unless the host is an alias from the SSH config (it has no dot).
 */
export function remoteWebUrl(remote: string): string | null {
  const web = parseWebUrl(remote);
  if (web) return web.href.replace(/(\.git)?\/*$/, "");

  const ssh =
    /^ssh:\/\/(?:[^@/]+@)?([^:/]+)(?::\d+)?\/(.+)$/i.exec(remote) ??
    /^(?:[^@/:\\]+@)([^:/\\]+):(?!\/)(.+)$/.exec(remote);
  const [, host, path] = ssh ?? [];
  if (!host?.includes(".") || !path) return null;
  const url = parseWebUrl(`https://${host}/${path.replace(/(\.git)?\/*$/, "")}`);
  return url?.href ?? null;
}
