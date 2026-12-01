import { composeKit } from "@/core/kits/compose";
import type { ItemType } from "@/core/context/patterns";
import type { LibraryItem } from "@/core/library/item";
import { useKits, type ApplySource } from "../kits/useKits";
import { useItems, useLibraryState } from "../useLibrary";

/** What to apply to a new project: the slug of a kit and the ids of items, or null. */
export interface LibraryChoices {
  kit: string | null;
  designSystem: string | null;
  specTemplate: string | null;
}

export const NO_LIBRARY_CHOICES: LibraryChoices = {
  kit: null,
  designSystem: null,
  specTemplate: null,
};

export interface LibraryOption {
  value: string;
  label: string;
}

export interface NewProjectLibrary {
  status: "loading" | "none" | "unusable" | "ready";
  kits: LibraryOption[];
  designSystems: LibraryOption[];
  specTemplates: LibraryOption[];
  /** What is applied, or null if nothing was chosen or there is a problem. */
  source: ApplySource | null;
  /** Why the choices can't be used, or null. */
  problem: string | null;
}

const noOptions = { kits: [], designSystems: [], specTemplates: [] };

/** Reads the library for the form of a new project. Nothing is applied here. */
export function useNewProjectLibrary(choices: LibraryChoices): NewProjectLibrary {
  const state = useLibraryState();
  const usable = state.data !== undefined && state.data !== null && !state.data.problem;
  const kits = useKits(usable);
  const items = useItems(usable);
  const chosen = Object.values(choices).some((choice) => choice !== null);

  if (state.data === null) {
    // It was removed after something was chosen.
    const problem = chosen ? "There is no library any more." : null;
    return { status: "none", ...noOptions, source: null, problem };
  }
  if (state.isError || kits.isError || items.isError || state.data?.problem) {
    const problem = chosen ? "The library can't be read." : null;
    return { status: "unusable", ...noOptions, source: null, problem };
  }
  if (!kits.data || !items.data) {
    const problem = chosen ? "The library is still being read." : null;
    return { status: "loading", ...noOptions, source: null, problem };
  }

  const valid = kits.data.kits.flatMap(({ slug, details }) => (details ? [{ slug, details }] : []));
  const all = items.data.items;
  const ofType = (type: ItemType): LibraryOption[] =>
    all
      .filter((item) => item.type === type && item.details !== null)
      .map(({ id, name }) => ({ value: id, label: name }));

  const kit = valid.find(({ slug }) => slug === choices.kit) ?? null;
  const ids = [choices.designSystem, choices.specTemplate].filter((id) => id !== null);
  const found = ids
    .map((id) => all.find((item) => item.id === id && item.details !== null))
    .filter((item): item is LibraryItem => item !== undefined);

  const base = {
    status: "ready" as const,
    kits: valid.map(({ slug, details }) => ({ value: slug, label: details.name })),
    designSystems: ofType("design-system"),
    specTemplates: ofType("spec-template"),
  };
  if ((choices.kit !== null && kit === null) || found.length < ids.length) {
    const problem = "Something that you chose isn't in the library any more. Choose again.";
    return { ...base, source: null, problem };
  }
  const composed = composeKit(kit, found);
  if (composed === null || composed.problem !== null) {
    return { ...base, source: null, problem: composed?.problem ?? null };
  }
  const source: ApplySource = {
    key: `new:${JSON.stringify(composed.kit)}`,
    kit: composed.kit,
    kitOf: composed.kitOf,
    isUpdate: false,
  };
  return { ...base, source, problem: null };
}
