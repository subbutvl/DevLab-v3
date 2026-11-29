import { existsSync, openSync, readdirSync, readSync, closeSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { scanFilters, type ScanIO } from "@/core/scanning/pipeline";
import type { ScanCandidate } from "@/core/types";

export const FIXTURES = resolve(import.meta.dirname, "../fixtures/projects");

/** Stand-in for `.git` (see tests/fixtures/projects/README.md). */
const GIT_DIR = "_git";
const MARKER_DEPTH = 2;

function globMatch(pattern: string, name: string): boolean {
  const escaped = pattern
    .toLowerCase()
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replaceAll("*", ".*");
  return new RegExp(`^${escaped}$`).test(name.toLowerCase());
}

function matches(markers: string[], rel: string): boolean {
  const name = rel.split("/").at(-1) ?? rel;
  return markers.some((marker) =>
    marker.includes("/")
      ? rel.toLowerCase() === marker.toLowerCase() ||
        rel.toLowerCase().endsWith(`/${marker.toLowerCase()}`)
      : globMatch(marker, name),
  );
}

/**
 * The candidate the Rust scanner would report for a fixture folder: markers up to two
 * folder levels deep (mirrors `collect_markers` in src-tauri/src/scanner.rs, whose own
 * test checks the boundaries against the same fixtures).
 */
export function fixtureCandidate(name: string): ScanCandidate {
  const path = join(FIXTURES, name);
  const { markers } = scanFilters();
  const found: string[] = [];

  const walk = (dir: string, rel: string, depth: number) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isFile() && matches(markers, childRel)) found.push(childRel);
      const skipped =
        entry.name.startsWith(".") || entry.name === GIT_DIR || entry.name === "node_modules";
      if (entry.isDirectory() && depth < MARKER_DEPTH && !skipped) {
        walk(join(dir, entry.name), childRel, depth + 1);
      }
    }
  };
  walk(path, "", 0);

  return {
    rootId: "fixtures",
    path,
    markersFound: found.sort(),
    hasGit: existsSync(join(path, GIT_DIR)),
    dirModifiedAt: statSync(path).mtime.toISOString(),
  };
}

/** Real file-system I/O, like Rust's fs_read_text / fs_stat but without the allowlist. */
export const nodeScanIO: ScanIO = {
  readText(path, maxBytes) {
    if (!existsSync(path) || !statSync(path).isFile()) return Promise.resolve(null);
    const buffer = Buffer.alloc(maxBytes);
    const fd = openSync(path, "r");
    try {
      const read = readSync(fd, buffer, 0, maxBytes, 0);
      return Promise.resolve(buffer.subarray(0, read).toString("utf8"));
    } finally {
      closeSync(fd);
    }
  },
  exists(paths) {
    return Promise.resolve(paths.map((path) => existsSync(path)));
  },
};
