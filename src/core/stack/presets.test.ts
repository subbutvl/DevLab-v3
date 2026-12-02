import { describe, expect, it } from "vitest";
import type { StackCatalog } from "./catalog";
import type { StackSet } from "./preview";
import { presetProblem, sameChoices, validatePresetName } from "./presets";

const set = (choices: string[]): StackSet => ({
  choices,
  commands: [],
  files: null,
  changes: [],
  adds: [],
  copies: null,
});

const catalog: StackCatalog & { sets: StackSet[] } = {
  categories: [
    { id: "base", label: "Project", multiple: false, required: true },
    { id: "css", label: "CSS", multiple: false, required: false },
  ],
  choices: [
    {
      id: "phone",
      category: "base",
      label: "Phone",
      needs: [],
      conflicts: [],
    },
    {
      id: "web",
      category: "base",
      label: "Web",
      needs: [],
      conflicts: [],
    },
    {
      id: "paint",
      category: "css",
      label: "Paint",
      needs: [{ anyOf: ["web"], reason: "Paint needs Web." }],
      conflicts: [],
    },
  ],
  sets: [set(["web"])],
};

describe("saved presets", () => {
  it("checks the name like a workspace name", () => {
    expect(validatePresetName(" Web app ")).toBeNull();
    expect(validatePresetName("  ")).toBe("Enter a name.");
    expect(validatePresetName("x".repeat(60))).toBeNull();
    expect(validatePresetName("x".repeat(61))).toBe("Use at most 60 characters.");
  });

  it("says why a preset can't be used any more", () => {
    expect(presetProblem(catalog, ["web"])).toBeNull();
    // A rule, an unknown id, or a combination that isn't on the list.
    expect(presetProblem(catalog, ["phone", "paint"])).toBe("Paint needs Web.");
    expect(presetProblem(catalog, ["paint"])).toBe("Choose something for Project.");
    expect(presetProblem(catalog, ["web", "gone"])).toBe("DevLab doesn't know gone.");
    expect(presetProblem(catalog, ["web", "paint"])).toBe(
      "This combination isn't tested any more, so DevLab doesn't create it.",
    );
    expect(presetProblem(catalog, [])).toBe("Choose something for Project.");
    expect(presetProblem(catalog, ["phone"])).toBe(
      "This combination isn't tested any more, so DevLab doesn't create it.",
    );
  });

  it("compares choices in any order", () => {
    expect(sameChoices(["a", "b"], ["b", "a"])).toBe(true);
    expect(sameChoices(["a"], ["a", "b"])).toBe(false);
  });
});
