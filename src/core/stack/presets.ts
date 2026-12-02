import type { StackCatalog } from "./catalog";
import { findSet, type StackSet } from "./preview";
import { selectionProblems } from "./selection";

/**
 * The user's own presets (SPEC-phase-5.md §5.6). They're only ids of choices, like the
 * presets from Rust. Rust checks them again before anything is created.
 */

export const PRESET_NAME_MAX = 60;
/** More than any tested set has. */
export const PRESET_CHOICES_MAX = 20;

export interface SavedPreset {
  id: string;
  name: string;
  choices: string[];
  createdAt: string;
}

export function validatePresetName(name: string): string | null {
  const trimmed = name.trim();
  if (trimmed.length === 0) return "Enter a name.";
  if (trimmed.length > PRESET_NAME_MAX) return `Use at most ${PRESET_NAME_MAX} characters.`;
  return null;
}

/**
 * Why a preset can't be used now, or null. The catalog can change with a new version of
 * DevLab, so a saved preset can stop working. It stays, and says why.
 */
export function presetProblem(
  catalog: StackCatalog & { sets: readonly StackSet[] },
  choices: readonly string[],
): string | null {
  const [problem] = selectionProblems(catalog, choices);
  if (problem) return problem.reason;
  if (findSet(catalog.sets, choices) === null) {
    return "This combination isn't tested any more, so DevLab doesn't create it.";
  }
  return null;
}

/** Whether exactly these choices are chosen, in any order. */
export function sameChoices(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id));
}
