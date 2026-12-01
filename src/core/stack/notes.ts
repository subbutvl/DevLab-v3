/** Known problems and what is needed, to read before creating (ADR-0012 §4). */

export interface StackNote {
  /** It's shown if all of them are chosen. */
  choices: readonly string[];
  title: string;
  text: string;
  /** How to fix it, one step each. Empty if it's only information. */
  fix: readonly string[];
}

/** The notes for a selection, in their order. */
export function notesFor<Note extends StackNote>(
  notes: readonly Note[],
  selected: readonly string[],
): Note[] {
  return notes.filter(({ choices }) => choices.every((id) => selected.includes(id)));
}
