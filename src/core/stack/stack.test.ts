import { describe, expect, it } from "vitest";
import { catalogProblems, type StackCatalog, type StackChoice } from "./catalog";
import { choiceState, chosenIn, clearCategory, selectionProblems, toggleChoice } from "./selection";

// No real stacks: the rules have to work for any catalog.
const choice = (id: string, category: string, rules: Partial<StackChoice> = {}): StackChoice => ({
  id,
  category,
  label: id.toUpperCase(),
  needs: [],
  conflicts: [],
  ...rules,
});

const CATALOG: StackCatalog = {
  categories: [
    { id: "base", label: "Base", multiple: false, required: true },
    { id: "store", label: "Store", multiple: false, required: false },
    { id: "access", label: "Access", multiple: false, required: false },
    { id: "extras", label: "Extras", multiple: true, required: false },
  ],
  choices: [
    choice("web", "base"),
    choice("phone", "base"),
    choice("table", "store"),
    choice("document", "store"),
    choice("mapper", "access", {
      needs: [{ anyOf: ["table"], reason: "Mapper needs Table." }],
      conflicts: [{ with: "document", reason: "Mapper doesn't work with Document." }],
    }),
    choice("login", "extras", {
      needs: [
        { anyOf: ["table", "document"], reason: "Login needs a store." },
        { anyOf: ["web"], reason: "Login needs Web." },
      ],
    }),
    choice("paint", "extras", { conflicts: [{ with: "phone", reason: "Paint is only for Web." }] }),
    choice("checker", "extras"),
  ],
};

const reasons = (selected: string[]) =>
  selectionProblems(CATALOG, selected).map(({ reason }) => reason);

describe("selectionProblems", () => {
  it("allows selections that meet every rule", () => {
    expect(reasons(["web"])).toEqual([]);
    expect(reasons(["web", "table", "mapper", "login", "paint", "checker"])).toEqual([]);
    expect(reasons(["web", "document", "login"])).toEqual([]);
  });

  it("finds missing, double and unknown choices", () => {
    expect(reasons([])).toEqual(["Choose something for Base."]);
    expect(reasons(["web", "phone"])).toEqual(["Choose only one for Base."]);
    expect(reasons(["web", "checker", "checker"])).toEqual(["CHECKER is there twice."]);
    expect(reasons(["web", "evil", "__proto__", "constructor"])).toEqual([
      "DevLab doesn't know evil.",
      "DevLab doesn't know __proto__.",
      "DevLab doesn't know constructor.",
    ]);
  });

  it("needs all rules to be met, each by any of its choices", () => {
    expect(reasons(["phone", "login"])).toEqual(["Login needs a store.", "Login needs Web."]);
    expect(reasons(["phone", "table", "login"])).toEqual(["Login needs Web."]);
  });

  it("shows a conflict at both choices, whichever of them has the rule", () => {
    for (const selected of [
      ["phone", "paint"],
      ["paint", "phone"],
    ]) {
      const problems = selectionProblems(CATALOG, selected);
      expect(problems.map((problem) => problem.choice).sort()).toEqual(["paint", "phone"]);
      expect(new Set(problems.map(({ reason }) => reason))).toEqual(
        new Set(["Paint is only for Web."]),
      );
    }
  });
});

describe("choiceState", () => {
  const state = (selected: string[], id: string) => choiceState(CATALOG, selected, id);

  it("knows what is chosen, available and blocked, with every reason", () => {
    expect(state(["web"], "web")).toEqual({ kind: "chosen" });
    expect(state(["web"], "checker")).toEqual({ kind: "available" });
    expect(state(["phone"], "login")).toEqual({
      kind: "blocked",
      reasons: ["Login needs a store.", "Login needs Web."],
    });
    expect(state(["web", "document"], "mapper")).toEqual({
      kind: "blocked",
      reasons: ["Mapper needs Table.", "Mapper doesn't work with Document."],
    });
    expect(state(["web"], "evil").kind).toBe("blocked");
  });

  it("blocks in both directions", () => {
    expect(state(["phone"], "paint").kind).toBe("blocked");
    expect(state(["web", "paint"], "phone").kind).toBe("blocked");
  });

  it("checks a replacement as it would be afterwards", () => {
    const catalog: StackCatalog = {
      categories: [{ id: "one", label: "One", multiple: false, required: false }],
      choices: [
        choice("a", "one", { conflicts: [{ with: "b", reason: "Not with B." }] }),
        choice("b", "one"),
        choice("c", "one", { needs: [{ anyOf: ["a"], reason: "Needs A." }] }),
      ],
    };
    // The old one goes, so it can't be in conflict, and can't meet a need either.
    expect(choiceState(catalog, ["a"], "b")).toEqual({ kind: "available" });
    expect(choiceState(catalog, ["a"], "c")).toEqual({ kind: "blocked", reasons: ["Needs A."] });
  });

  it("isn't blocked by problems of other choices that it could solve", () => {
    expect(reasons(["web", "login"])).toEqual(["Login needs a store."]);
    expect(state(["web", "login"], "table")).toEqual({ kind: "available" });
  });
});

describe("toggleChoice", () => {
  const toggle = (selected: string[], id: string) => toggleChoice(CATALOG, selected, id);

  it("adds, removes, and replaces only in categories with one choice", () => {
    expect(toggle(["web"], "checker")).toEqual(["web", "checker"]);
    expect(toggle(["web", "checker"], "paint")).toEqual(["web", "checker", "paint"]);
    expect(toggle(["web", "checker"], "checker")).toEqual(["web"]);
    expect(toggle(["web", "table"], "document")).toEqual(["web", "document"]);
  });

  it("changes nothing if the choice is blocked or unknown", () => {
    expect(toggle(["phone"], "paint")).toEqual(["phone"]);
    expect(toggle(["web"], "evil")).toEqual(["web"]);
  });

  it("never removes or adds other choices: it shows what doesn't work any more", () => {
    const left = toggle(["web", "table", "mapper", "login"], "table");
    expect(left).toEqual(["web", "mapper", "login"]);
    expect(reasons(left)).toEqual(["Mapper needs Table.", "Login needs a store."]);
    // Login needs Web, but replacing the base doesn't remove it.
    const replaced = toggle(["web", "table", "login"], "phone");
    expect(replaced).toEqual(["table", "login", "phone"]);
    expect(reasons(replaced)).toEqual(["Login needs Web."]);
  });

  it("doesn't change the selection it was given", () => {
    const selected = Object.freeze(["web", "table"]);
    expect(toggleChoice(CATALOG, selected, "document")).toEqual(["web", "document"]);
    expect(selected).toEqual(["web", "table"]);
  });

  it("never adds a choice that brings its own problem, in any order", () => {
    // Every selection that can be reached by adding choices, from nothing.
    const ids = CATALOG.choices.map(({ id }) => id);
    const seen = new Set<string>();
    const open: string[][] = [[]];
    for (let selected = open.pop(); selected; selected = open.pop()) {
      for (const id of ids.filter((item) => !selected.includes(item))) {
        const next = toggle(selected, id);
        const available = choiceState(CATALOG, selected, id).kind === "available";
        expect(next.includes(id)).toBe(available);
        if (!available) continue;
        const own = selectionProblems(CATALOG, next).filter((problem) => problem.choice === id);
        expect(own, `${selected.join()} + ${id}`).toEqual([]);
        const key = [...next].sort().join();
        if (!seen.has(key)) {
          seen.add(key);
          open.push(next);
        }
      }
    }
    expect(seen.size).toBeGreaterThan(40);
  });
});

describe("catalogProblems", () => {
  const problems = (choices: StackChoice[], categories = CATALOG.categories) =>
    catalogProblems({ categories, choices });

  it("accepts a catalog without mistakes", () => {
    expect(catalogProblems(CATALOG)).toEqual([]);
  });

  it("finds ids that are there twice, and unknown ones", () => {
    const found = problems(
      [
        choice("web", "base"),
        choice("web", "base"),
        choice("lost", "nowhere"),
        choice("odd", "extras", {
          needs: [{ anyOf: ["web", "gone"], reason: "" }],
          conflicts: [
            { with: "missing", reason: "" },
            { with: "odd", reason: "" },
          ],
        }),
      ],
      [...CATALOG.categories, { id: "base", label: "Again", multiple: true, required: false }],
    );
    expect(found).toEqual([
      "Category base is there twice.",
      "Choice web is there twice.",
      "lost is in an unknown category: nowhere.",
      "odd conflicts with unknown missing.",
      "odd conflicts with itself.",
      "odd needs unknown gone.",
    ]);
  });

  it("finds needs that can never be met", () => {
    const cases: Partial<StackChoice>[] = [
      { needs: [{ anyOf: [], reason: "" }] },
      { needs: [{ anyOf: ["web"], reason: "" }], conflicts: [{ with: "web", reason: "" }] },
      // Only one of them can be chosen.
      { category: "base", needs: [{ anyOf: ["web"], reason: "" }] },
    ];
    for (const rules of cases) {
      const found = problems([choice("web", "base"), choice("x", "extras", rules)]);
      expect(found).toEqual(["x has a need that can't be met."]);
    }
    // One of two is enough.
    const needs = [{ anyOf: ["phone", "web"], reason: "" }];
    const conflicts = [{ with: "web", reason: "" }];
    const both = [choice("web", "base"), choice("phone", "base")];
    expect(problems([...both, choice("x", "extras", { needs, conflicts })])).toEqual([]);
  });

  it("finds a required category without choices", () => {
    expect(problems([])).toEqual(["Category base is required, but has no choices."]);
  });
});

describe("choosing nothing", () => {
  it("finds what is chosen in a category", () => {
    expect(chosenIn(CATALOG, ["web", "login", "checker"], "extras")).toEqual(["login", "checker"]);
    expect(chosenIn(CATALOG, ["web", "login"], "store")).toEqual([]);
    expect(chosenIn(CATALOG, ["unknown"], "extras")).toEqual([]);
  });

  it("removes only that category's choices, and adds nothing", () => {
    const selected = ["web", "login", "table", "checker"];
    expect(clearCategory(CATALOG, selected, "extras")).toEqual(["web", "table"]);
    // A choice that needs it stays, and its problem is shown.
    expect(clearCategory(CATALOG, selected, "store")).toEqual(["web", "login", "checker"]);
    expect(clearCategory(CATALOG, selected, "access")).toEqual(selected);
    expect(clearCategory(CATALOG, ["unknown", "login"], "extras")).toEqual(["unknown"]);
  });
});
