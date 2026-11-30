import { z } from "zod";
import type { Project } from "../types";

/** Filtering, sorting and saved view preferences of the dashboard (SPEC-phase-1.md §4). */

export const PROJECT_COLUMNS = [
  "name",
  "stacks",
  "framework",
  "modified",
  "workspace",
  "artifacts",
  "path",
] as const;
export type ProjectColumnId = (typeof PROJECT_COLUMNS)[number];

export const PROJECT_SORT_KEYS = ["name", "framework", "modified", "workspace", "path"] as const;
export type ProjectSortKey = (typeof PROJECT_SORT_KEYS)[number];

export interface ProjectSort {
  key: ProjectSortKey;
  desc: boolean;
}

/** The dashboard scope: every project, or one workspace id. */
export const ALL_PROJECTS = "all";

/** Filter value for projects without any known stack. */
export const OTHER_STACK = "other";

/** Saved per workspace. Unknown or damaged fields fall back to their defaults. */
export const projectViewSchema = z.object({
  sort: z
    .object({ key: z.enum(PROJECT_SORT_KEYS), desc: z.boolean() })
    .catch({ key: "modified", desc: true }),
  hiddenColumns: z.array(z.enum(PROJECT_COLUMNS)).catch(["artifacts", "path"]),
  /** Stack ids or OTHER_STACK; empty = any. */
  stacks: z.array(z.string()).catch([]),
  frameworks: z.array(z.string()).catch([]),
});

export type ProjectView = z.output<typeof projectViewSchema>;

export const DEFAULT_PROJECT_VIEW: ProjectView = {
  sort: { key: "modified", desc: true },
  hiddenColumns: ["artifacts", "path"],
  stacks: [],
  frameworks: [],
};

export interface ProjectFilter {
  search: string;
  stacks: readonly string[];
  frameworks: readonly string[];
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

/** Every search word must appear in the name, a manifest name, the path or the notes. */
function matchesSearch(project: Project, words: readonly string[]): boolean {
  if (words.length === 0) return true;
  const text = [
    project.name,
    ...project.stacks.map((stack) => stack.manifestName ?? ""),
    project.path,
    project.notes,
  ]
    .join("\n")
    .toLowerCase();
  return words.every((word) => text.includes(word));
}

export function filterProjects(projects: readonly Project[], filter: ProjectFilter): Project[] {
  const words = filter.search.toLowerCase().split(/\s+/).filter(Boolean);
  return projects.filter(
    (project) =>
      (filter.stacks.length === 0 ||
        stackKeys(project).some((key) => filter.stacks.includes(key))) &&
      (filter.frameworks.length === 0 ||
        project.stacks.some(
          (stack) => stack.framework !== null && filter.frameworks.includes(stack.framework),
        )) &&
      matchesSearch(project, words),
  );
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Pinned projects first, then the chosen order. Missing values always sort last. */
export function sortProjects(
  projects: readonly Project[],
  sort: ProjectSort,
  workspaceNames: ReadonlyMap<string, string>,
): Project[] {
  const valueOf = (project: Project): string | null => {
    switch (sort.key) {
      case "name":
        return project.name;
      case "framework":
        return primaryFramework(project);
      case "modified":
        return project.dirModifiedAt;
      case "workspace":
        return workspaceNames.get(project.workspaceId) ?? null;
      case "path":
        return project.path;
    }
  };
  const compareValues = (a: string, b: string): number => {
    if (sort.key !== "modified") return collator.compare(a, b);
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
export function filterOptions(projects: readonly Project[]): {
  stacks: FilterOption[];
  frameworks: FilterOption[];
} {
  return {
    stacks: countValues(projects.flatMap((project) => [...new Set(stackKeys(project))])),
    frameworks: countValues(
      projects.flatMap((project) => [
        ...new Set(project.stacks.flatMap((stack) => stack.framework ?? [])),
      ]),
    ),
  };
}
