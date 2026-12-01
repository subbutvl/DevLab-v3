/**
 * What can be chosen for a new project, and which choices work together
 * (SPEC-phase-5.md §2, ADR-0012). Rust has the catalog and checks every request again. This
 * only shows what is possible, and knows no specific stacks.
 */

export interface StackCategory {
  id: string;
  label: string;
  /** Otherwise, choosing another one replaces it. */
  multiple: boolean;
  required: boolean;
}

/** At least one of `anyOf` has to be chosen. */
export interface NeedsRule {
  anyOf: readonly string[];
  reason: string;
}

/** Works in both directions. */
export interface ConflictRule {
  with: string;
  reason: string;
}

export interface StackChoice {
  id: string;
  /** The id of its category. */
  category: string;
  label: string;
  /** All of them have to be met. */
  needs: readonly NeedsRule[];
  conflicts: readonly ConflictRule[];
}

export interface StackCatalog {
  categories: readonly StackCategory[];
  choices: readonly StackChoice[];
}

function duplicates(ids: readonly string[]): string[] {
  return [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))];
}

/** Why two choices can't be combined, from either side. */
export function conflictReasons(a: StackChoice, b: StackChoice): string[] {
  const reasons = [
    ...a.conflicts.filter((rule) => rule.with === b.id),
    ...b.conflicts.filter((rule) => rule.with === a.id),
  ].map(({ reason }) => reason);
  return [...new Set(reasons)];
}

/** Mistakes in the catalog itself. Empty if it can be used. */
export function catalogProblems({ categories, choices }: StackCatalog): string[] {
  const categoryById = new Map(categories.map((category) => [category.id, category]));
  const choiceById = new Map(choices.map((choice) => [choice.id, choice]));
  const problems = [
    ...duplicates(categories.map(({ id }) => id)).map((id) => `Category ${id} is there twice.`),
    ...duplicates(choices.map(({ id }) => id)).map((id) => `Choice ${id} is there twice.`),
  ];
  for (const { id, required } of categories) {
    if (required && !choices.some(({ category }) => category === id)) {
      problems.push(`Category ${id} is required, but has no choices.`);
    }
  }
  for (const choice of choices) {
    const { id, needs, conflicts } = choice;
    const category = categoryById.get(choice.category);
    if (!category) problems.push(`${id} is in an unknown category: ${choice.category}.`);
    for (const { with: other } of conflicts) {
      if (other === id) problems.push(`${id} conflicts with itself.`);
      else if (!choiceById.has(other)) problems.push(`${id} conflicts with unknown ${other}.`);
    }
    for (const { anyOf } of needs) {
      const unknown = anyOf.filter((other) => !choiceById.has(other));
      problems.push(...unknown.map((other) => `${id} needs unknown ${other}.`));
      const possible = anyOf.some((other) => {
        const needed = choiceById.get(other);
        if (!needed || conflictReasons(choice, needed).length > 0) return false;
        // Only one of them can be chosen.
        const replaces = needed.category === choice.category && category?.multiple === false;
        return other === id || !replaces;
      });
      if (!possible) problems.push(`${id} has a need that can't be met.`);
    }
  }
  return [...new Set(problems)];
}
