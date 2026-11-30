import { z } from "zod";
import { PROJECT_STATUSES, type ProjectStatus } from "../activity/status";
import type { Project } from "../types";

/** Filtering, sorting and saved view preferences of the dashboard (SPEC-phase-1.md §4). */

export const PROJECT_COLUMNS = [
  "favorite",
  "name",
  "stacks",
  "framework",
  "git",
  "activity",
  "status",
  "workspace",
  "artifacts",
  "tags",
  "path",
] as const;
export type ProjectColumnId = (typeof PROJECT_COLUMNS)[number];

export const PROJECT_SORT_KEYS = [
  "name",
  "framework",
  "activity",
  "status",
  "workspace",
  "path",
] as const;
export type ProjectSortKey = (typeof PROJECT_SORT_KEYS)[number];

export interface ProjectSort {
  key: ProjectSortKey;
  desc: boolean;
}

/** The dashboard scope: every project, or one workspace id. */
export const ALL_PROJECTS = "all";

/** Filter value for projects without any known stack. */
export const OTHER_STACK = "other";

/** Views saved before M6 call the activity column "modified". */
const renamed = (value: unknown) => (value === "modified" ? "activity" : value);

/** Views saved before M8 don't know the Tags column. It starts hidden. */
function hideTagsColumn(saved: unknown): unknown {
  if (typeof saved !== "object" || saved === null || "favoritesOnly" in saved) return saved;
  if (!("hiddenColumns" in saved) || !Array.isArray(saved.hiddenColumns)) return saved;
  const hidden: unknown[] = saved.hiddenColumns;
  return { ...saved, hiddenColumns: [...hidden, "tags"] };
}

const viewFieldsSchema = z.object({
  sort: z
    .object({ key: z.preprocess(renamed, z.enum(PROJECT_SORT_KEYS)), desc: z.boolean() })
    .catch({ key: "activity", desc: true }),
  hiddenColumns: z
    .array(z.preprocess(renamed, z.enum(PROJECT_COLUMNS)))
    .catch(["artifacts", "tags", "path"]),
  /** Stack ids or OTHER_STACK; empty = any. */
  stacks: z.array(z.string()).catch([]),
  frameworks: z.array(z.string()).catch([]),
  statuses: z.array(z.enum(PROJECT_STATUSES)).catch([]),
  /** Only projects with uncommitted changes. */
  dirtyOnly: z.boolean().catch(false),
  favoritesOnly: z.boolean().catch(false),
});

/** Saved per workspace. Unknown or damaged fields fall back to their defaults. */
export const projectViewSchema = z.preprocess(hideTagsColumn, viewFieldsSchema);

export type ProjectView = z.output<typeof projectViewSchema>;

export const DEFAULT_PROJECT_VIEW: ProjectView = {
  sort: { key: "activity", desc: true },
  hiddenColumns: ["artifacts", "tags", "path"],
  stacks: [],
  frameworks: [],
  statuses: [],
  dirtyOnly: false,
  favoritesOnly: false,
};

export interface ProjectFilter {
  search: string;
  stacks: readonly string[];
  frameworks: readonly string[];
  statuses: readonly ProjectStatus[];
  dirtyOnly: boolean;
  favoritesOnly: boolean;
}

/** Depends on the settings and the time, so it's passed in. Null = not known yet. */
export type StatusOf = (project: Project) => ProjectStatus | null;

export function hasUncommittedChanges({ git }: Project): boolean {
  return git !== null && git.dirtyCount + git.untrackedCount > 0;
}

export function projectsInScope(projects: readonly Project[], scope: string): Project[] {
  return projects.filter((project) => scope === ALL_PROJECTS || project.workspaceId === scope);
}

export function primaryFramework(project: Project): string | null {
  return project.stacks[0]?.framework ?? null;
}

function stackKeys(project: Project): string[] {
  return project.stacks.length === 0 ? [OTHER_STACK] : project.stacks.map((stack) => stack.stack);
}

/** Every search word must appear in the name, a manifest name, the path, a tag or the notes. */
function matchesSearch(project: Project, words: readonly string[]): boolean {
  if (words.length === 0) return true;
  const text = [
    project.name,
    ...project.stacks.map((stack) => stack.manifestName ?? ""),
    project.path,
    ...project.tags,
    project.notes,
  ]
    .join("\n")
    .toLowerCase();
  return words.every((word) => text.includes(word));
}

export function filterProjects(
  projects: readonly Project[],
  filter: ProjectFilter,
  statusOf: StatusOf,
): Project[] {
  const words = filter.search.toLowerCase().split(/\s+/).filter(Boolean);
  const matchesStatus = (project: Project): boolean => {
    if (filter.statuses.length === 0) return true;
    const status = statusOf(project);
    return status !== null && filter.statuses.includes(status);
  };
  return projects.filter(
    (project) =>
      (filter.stacks.length === 0 ||
        stackKeys(project).some((key) => filter.stacks.includes(key))) &&
      (filter.frameworks.length === 0 ||
        project.stacks.some(
          (stack) => stack.framework !== null && filter.frameworks.includes(stack.framework),
        )) &&
      matchesStatus(project) &&
      (!filter.dirtyOnly || hasUncommittedChanges(project)) &&
      (!filter.favoritesOnly || project.favorite) &&
      matchesSearch(project, words),
  );
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Pinned projects first, then the chosen order. Missing values always sort last. */
export function sortProjects(
  projects: readonly Project[],
  sort: ProjectSort,
  workspaceNames: ReadonlyMap<string, string>,
  statusOf: StatusOf,
): Project[] {
  const valueOf = (project: Project): string | null => {
    switch (sort.key) {
      case "name":
        return project.name;
      case "framework":
        return primaryFramework(project);
      case "activity":
        return project.lastActivityAt;
      case "status": {
        const status = statusOf(project);
        return status === null ? null : String(PROJECT_STATUSES.indexOf(status));
      }
      case "workspace":
        return workspaceNames.get(project.workspaceId) ?? null;
      case "path":
        return project.path;
    }
  };
  const compareValues = (a: string, b: string): number => {
    if (sort.key !== "activity") return collator.compare(a, b);
    return a < b ? -1 : a > b ? 1 : 0; // UTC ISO 8601 strings sort as text
  };

  return [...projects].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    const left = valueOf(a);
    const right = valueOf(b);
    if (left === null || right === null) {
      if (left !== right) return left === null ? 1 : -1;
    } else {
      const order = compareValues(left, right);
      if (order !== 0) return sort.desc ? -order : order;
    }
    return collator.compare(a.name, b.name) || collator.compare(a.path, b.path);
  });
}

export interface FilterOption {
  value: string;
  count: number;
}

function countValues(values: readonly string[]): FilterOption[] {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => collator.compare(a.value, b.value));
}

/** Filter choices, each with the number of projects that have it. */
export function filterOptions(
  projects: readonly Project[],
  statusOf: StatusOf,
): {
  stacks: FilterOption[];
  frameworks: FilterOption[];
  /** From most to least active; statuses without projects are left out. */
  statuses: { value: ProjectStatus; count: number }[];
} {
  const statuses = projects.map(statusOf);
  return {
    stacks: countValues(projects.flatMap((project) => [...new Set(stackKeys(project))])),
    frameworks: countValues(
      projects.flatMap((project) => [
        ...new Set(project.stacks.flatMap((stack) => stack.framework ?? [])),
      ]),
    ),
    statuses: PROJECT_STATUSES.map((value) => ({
      value,
      count: statuses.filter((status) => status === value).length,
    })).filter((option) => option.count > 0),
  };
}
