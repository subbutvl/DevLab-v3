import { relativeTo } from "../paths";
import { mapLimit } from "../utils/mapLimit";
import { CONTEXT_PATTERNS, type ContextPattern, type ItemType } from "./patterns";

/** Projects read at the same time. */
const CONCURRENCY = 8;

export interface ContextProject {
  id: string;
  name: string;
  /** Absolute. */
  path: string;
}

/** What Rust found in one project. */
export interface FoundInProject {
  files: {
    path: string;
    /** Index of the pattern. */
    pattern: number;
    sizeBytes: number;
    modifiedAt: string | null;
  }[];
  incomplete: boolean;
}

export interface ContextFile {
  /** Unique, also across projects. */
  key: string;
  project: ContextProject;
  /** Relative to the project, with `/`. */
  path: string;
  type: ItemType;
  sizeBytes: number;
  modifiedAt: string | null;
}

export interface ContextResult {
  /** By path, then by project. */
  files: ContextFile[];
  /** Names of projects that may have more files. */
  incomplete: string[];
  /** Projects that couldn't be read. */
  problems: { project: string; message: string }[];
}

/** Throws if the project can't be read. */
export type FindInProject = (
  path: string,
  patterns: readonly ContextPattern[],
) => Promise<FoundInProject>;

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Finds the AI context files of all projects. One that can't be read doesn't stop it. */
export async function findContext(
  projects: readonly ContextProject[],
  find: FindInProject,
  isCancelled: () => boolean = () => false,
): Promise<ContextResult> {
  const result: ContextResult = { files: [], incomplete: [], problems: [] };
  await mapLimit(projects, CONCURRENCY, async (project) => {
    if (isCancelled()) return;
    try {
      const found = await find(project.path, CONTEXT_PATTERNS);
      if (found.incomplete) result.incomplete.push(project.name);
      const nested = nestedFolders(project, projects);
      for (const { pattern, ...file } of found.files) {
        const type = CONTEXT_PATTERNS[pattern]?.type;
        if (!type || isInside(file.path, nested)) continue;
        result.files.push({ ...file, key: `${project.id}:${file.path}`, project, type });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      result.problems.push({ project: project.name, message });
    }
  });
  // The projects finish in any order.
  result.files.sort(
    (a, b) =>
      collator.compare(a.path, b.path) ||
      collator.compare(a.project.name, b.project.name) ||
      a.key.localeCompare(b.key),
  );
  result.incomplete.sort(collator.compare);
  result.problems.sort((a, b) => collator.compare(a.project, b.project));
  return result;
}

/** Projects inside this one, as lower-case relative paths. They list their own files. */
function nestedFolders(project: ContextProject, all: readonly ContextProject[]): string[] {
  return all
    .map((other) => relativeTo(other.path, project.path))
    .filter((path) => path !== null && path !== "")
    .map((path) => `${(path ?? "").toLowerCase()}/`);
}

function isInside(path: string, folders: readonly string[]): boolean {
  const lower = path.toLowerCase();
  return folders.some((folder) => lower.startsWith(folder));
}

export interface ContextFilter {
  /** Every word has to be in the path or the project's name. */
  query: string;
  /** Null shows every type. */
  type: ItemType | null;
}

export function filterContext(
  files: readonly ContextFile[],
  { query, type }: ContextFilter,
): ContextFile[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return files.filter((file) => {
    if (type !== null && file.type !== type) return false;
    const text = `${file.path} ${file.project.name}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** The types that were found, with how many files each has. */
export function countTypes(files: readonly ContextFile[]): ReadonlyMap<ItemType, number> {
  const counts = new Map<ItemType, number>();
  for (const { type } of files) counts.set(type, (counts.get(type) ?? 0) + 1);
  return counts;
}
