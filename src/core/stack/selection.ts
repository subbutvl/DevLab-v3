import {
  conflictReasons,
  type StackCatalog,
  type StackCategory,
  type StackChoice,
} from "./catalog";

/**
 * What is chosen, and why something can't be (SPEC-phase-5.md §2). Nothing is ever added or
 * removed for the user, except that a category with one choice replaces it.
 */

export interface StackProblem {
  /** The choice that it's about, or null if it's about a category. */
  choice: string | null;
  category: string | null;
  reason: string;
}

const about = (choice: StackChoice, reason: string): StackProblem => {
  return { choice: choice.id, category: choice.category, reason };
};

function unmetNeeds(choice: StackChoice, selected: readonly string[]): StackProblem[] {
  return choice.needs
    .filter(({ anyOf }) => !anyOf.some((id) => selected.includes(id)))
    .map(({ reason }) => about(choice, reason));
}

/** Everything that is wrong with a selection. It can only be created if this is empty. */
export function selectionProblems(
  { categories, choices }: StackCatalog,
  selected: readonly string[],
): StackProblem[] {
  const problems: StackProblem[] = [];
  const found: StackChoice[] = [];
  for (const id of new Set(selected)) {
    const choice = choices.find((item) => item.id === id);
    if (choice) found.push(choice);
    else problems.push({ choice: id, category: null, reason: `DevLab doesn't know ${id}.` });
    if (selected.indexOf(id) !== selected.lastIndexOf(id)) {
      const category = choice?.category ?? null;
      problems.push({ choice: id, category, reason: `${choice?.label ?? id} is there twice.` });
    }
  }
  for (const { id, label, multiple, required } of categories) {
    const count = found.filter(({ category }) => category === id).length;
    const add = (reason: string) => problems.push({ choice: null, category: id, reason });
    if (required && count === 0) add(`Choose something for ${label}.`);
    if (!multiple && count > 1) add(`Choose only one for ${label}.`);
  }
  for (const [index, choice] of found.entries()) {
    problems.push(...unmetNeeds(choice, selected));
    for (const other of found.slice(index + 1)) {
      // Shown at both, because either one can be removed.
      for (const reason of conflictReasons(choice, other)) {
        problems.push(about(choice, reason), about(other, reason));
      }
    }
  }
  return problems;
}

export type ChoiceState =
  | { kind: "chosen" }
  | { kind: "available" }
  /** Every reason, each one once. */
  | { kind: "blocked"; reasons: string[] };

/** The chosen ids of a category, in the order of the selection. */
export function chosenIn(
  { choices }: StackCatalog,
  selected: readonly string[],
  category: string,
): string[] {
  const own = choices.filter((choice) => choice.category === category).map(({ id }) => id);
  return selected.filter((id) => own.includes(id));
}

/** For a card such as "No CSS framework", which isn't a choice itself. */
export function clearCategory(
  catalog: StackCatalog,
  selected: readonly string[],
  category: string,
): string[] {
  const removed = chosenIn(catalog, selected, category);
  return selected.filter((id) => !removed.includes(id));
}

/** What stays if `choice` is added. Only its own category can be affected. */
function keptWith(
  choice: StackChoice,
  category: StackCategory | undefined,
  { choices }: StackCatalog,
  selected: readonly string[],
): string[] {
  if (category?.multiple !== false) return [...selected];
  return selected.filter((id) => {
    return choices.find((item) => item.id === id)?.category !== choice.category;
  });
}

/**
 * Whether a choice can be added now. Only its own rules count: a problem that other choices
 * already have doesn't block it, because it could be what solves the problem.
 */
export function choiceState(
  catalog: StackCatalog,
  selected: readonly string[],
  id: string,
): ChoiceState {
  if (selected.includes(id)) return { kind: "chosen" };
  const choice = catalog.choices.find((item) => item.id === id);
  if (!choice) return { kind: "blocked", reasons: [`DevLab doesn't know ${id}.`] };
  const category = catalog.categories.find((item) => item.id === choice.category);
  const kept = keptWith(choice, category, catalog, selected);
  const reasons = [
    // Its own id counts: a need can be met by the choice itself.
    ...unmetNeeds(choice, [...kept, id]).map(({ reason }) => reason),
    ...catalog.choices
      .filter((other) => kept.includes(other.id))
      .flatMap((other) => conflictReasons(choice, other)),
  ];
  return reasons.length === 0
    ? { kind: "available" }
    : { kind: "blocked", reasons: [...new Set(reasons)] };
}

/**
 * Adds or removes a choice. A blocked one changes nothing. Removing always works, also if
 * others need it: they stay, and `selectionProblems` says why they don't work any more.
 */
export function toggleChoice(
  catalog: StackCatalog,
  selected: readonly string[],
  id: string,
): string[] {
  const state = choiceState(catalog, selected, id);
  if (state.kind === "chosen") return selected.filter((item) => item !== id);
  const choice = catalog.choices.find((item) => item.id === id);
  if (state.kind === "blocked" || !choice) return [...selected];
  const category = catalog.categories.find((item) => item.id === choice.category);
  return [...keptWith(choice, category, catalog, selected), id];
}
