import type { Project } from "./types";

/** Search and ranking of the command palette (SPEC-phase-1.md §11). */

export interface PaletteCommand {
  id: string;
  label: string;
  /** More words that find it. */
  keywords: string;
}

export type PaletteEntry<C extends PaletteCommand> =
  { kind: "project"; project: Project } | { kind: "command"; command: C };

/** Projects shown before anything is typed. */
const SUGGESTED_PROJECTS = 8;
/** More would be slow to show, and nobody scrolls that far. */
export const MAX_RESULTS = 50;

const RECENT_BONUS = 15;
const RECENT_HALF_LIFE_MS = 7 * 86_400_000;

const isWordChar = (char: string | undefined) => char !== undefined && /[\p{L}\p{N}]/u.test(char);

/**
 * How well one lowercase word matches a text: from 100 (equal) down to 10 (its letters
 * appear in order, spread out). Null = no match.
 */
export function matchScore(word: string, text: string): number | null {
  const target = text.toLowerCase();
  if (target === word) return 100;
  let at = target.indexOf(word);
  if (at === 0) return 90;
  if (at > 0) {
    for (; at !== -1; at = target.indexOf(word, at + 1)) {
      if (!isWordChar(target[at - 1])) return 75;
    }
    return 60;
  }

  // Letters in order. Every start is tried, because an early one can be spread out more.
  let shortest = Infinity;
  for (let start = target.indexOf(word.charAt(0)); start !== -1;) {
    let end = start;
    for (const char of word.slice(1)) {
      end = target.indexOf(char, end + 1);
      if (end === -1) break;
    }
    if (end === -1) break; // a later start can't match either
    shortest = Math.min(shortest, end - start + 1);
    start = target.indexOf(word.charAt(0), start + 1);
  }
  const score = (40 * word.length) / shortest;
  return score >= 10 ? score : null;
}

interface Field {
  text: string;
  weight: number;
}

/** Every word has to match some field. The score is the average of their best matches. */
function scoreFields(words: readonly string[], fields: readonly Field[]): number | null {
  let total = 0;
  for (const word of words) {
    let best = 0;
    for (const { text, weight } of fields) {
      best = Math.max(best, (matchScore(word, text) ?? 0) * weight);
    }
    if (best === 0) return null;
    total += best;
  }
  return total / words.length;
}

function projectFields(project: Project): Field[] {
  return [
    { text: project.name, weight: 1 },
    ...project.stacks.flatMap(({ manifestName }) =>
      manifestName === null ? [] : [{ text: manifestName, weight: 0.8 }],
    ),
    ...project.tags.map((tag) => ({ text: tag, weight: 0.7 })),
  ];
}

/** Fades over time, so it decides between similar matches but doesn't beat better ones. */
function recentBonus(project: Project, now: number): number {
  if (project.lastOpenedAt === null) return 0;
  const age = Math.max(0, now - Date.parse(project.lastOpenedAt));
  return Number.isNaN(age) ? 0 : RECENT_BONUS * 0.5 ** (age / RECENT_HALF_LIFE_MS);
}

/** Recently opened first, then pinned, favorites and the most active. */
function suggestProjects(projects: readonly Project[]): Project[] {
  const newestFirst = (a: string | null, b: string | null) =>
    a === b ? 0 : (a ?? "") > (b ?? "") ? -1 : 1; // UTC ISO 8601 strings sort as text
  return [...projects]
    .sort(
      (a, b) =>
        newestFirst(a.lastOpenedAt, b.lastOpenedAt) ||
        Number(b.pinned) - Number(a.pinned) ||
        Number(b.favorite) - Number(a.favorite) ||
        newestFirst(a.lastActivityAt, b.lastActivityAt),
    )
    .slice(0, SUGGESTED_PROJECTS);
}

/** What the palette lists for a query, best match first. */
export function searchPalette<C extends PaletteCommand>(
  query: string,
  projects: readonly Project[],
  commands: readonly C[],
  now: number,
): PaletteEntry<C>[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return [
      ...suggestProjects(projects).map((project) => ({ kind: "project" as const, project })),
      ...commands.map((command) => ({ kind: "command" as const, command })),
    ];
  }

  const found: { entry: PaletteEntry<C>; score: number; label: string }[] = [];
  for (const project of projects) {
    const score = scoreFields(words, projectFields(project));
    if (score === null) continue;
    found.push({
      entry: { kind: "project", project },
      score: score + recentBonus(project, now),
      label: project.name,
    });
  }
  for (const command of commands) {
    const score = scoreFields(words, [
      { text: command.label, weight: 1 },
      { text: command.keywords, weight: 0.8 },
    ]);
    if (score !== null) {
      found.push({ entry: { kind: "command", command }, score, label: command.label });
    }
  }
  return found
    .sort((a, b) => b.score - a.score || a.label.length - b.label.length)
    .slice(0, MAX_RESULTS)
    .map(({ entry }) => entry);
}
