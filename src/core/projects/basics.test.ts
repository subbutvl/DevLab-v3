import { describe, expect, it } from "vitest";
import {
  BASIC_FILES,
  basicsFor,
  basicsProblem,
  chosenFiles,
  DEFAULT_BASICS,
  type BasicFields,
} from "./basics";

const fields = (changes: Partial<BasicFields> = {}) => ({ ...DEFAULT_BASICS, ...changes });

describe("basicsFor", () => {
  it("only sends what the template has", () => {
    const chosen = fields({ license: "mit", holder: " Me ", description: " An app " });
    expect(basicsFor(chosen, BASIC_FILES, 2026)).toEqual({
      readme: "An app",
      gitignore: true,
      editorconfig: true,
      license: { kind: "mit", holder: "Me", year: 2026 },
    });
    expect(basicsFor(chosen, ["license"], 2026)).toEqual({
      readme: null,
      gitignore: false,
      editorconfig: false,
      license: { kind: "mit", holder: "Me", year: 2026 },
    });
    expect(basicsFor(chosen, [], 2026).license).toBeNull();
  });

  it("leaves out what isn't chosen", () => {
    const chosen = fields({ readme: false, description: "Kept in the form", license: "apache" });
    const basics = basicsFor(chosen, BASIC_FILES, 2026);
    expect(basics.readme).toBeNull();
    expect(basics.license).toEqual({ kind: "apache" });
  });
});

describe("chosenFiles", () => {
  it("has the name of each chosen file", () => {
    const all = basicsFor(fields({ license: "apache" }), BASIC_FILES, 2026);
    expect(chosenFiles(all)).toEqual(["README.md", ".gitignore", ".editorconfig", "LICENSE"]);
    expect(chosenFiles(basicsFor(fields(), ["editorconfig", "license"], 2026))).toEqual([
      ".editorconfig",
    ]);
    expect(chosenFiles(basicsFor(fields(), [], 2026))).toEqual([]);
  });
});

describe("basicsProblem", () => {
  const problem = (changes: Partial<BasicFields>, available = BASIC_FILES.slice()) =>
    basicsProblem(basicsFor(fields(changes), available, 2026));

  it("needs a name only for the MIT license", () => {
    expect(problem({})).toBeNull();
    expect(problem({ license: "apache" })).toBeNull();
    expect(problem({ license: "mit", holder: "  " })).toContain("Enter the name");
    expect(problem({ license: "mit" }, ["readme"])).toBeNull();
  });

  it("limits the texts that are used", () => {
    expect(problem({ license: "mit", holder: "é".repeat(100) })).toBeNull();
    expect(problem({ license: "mit", holder: "a".repeat(101) })).toContain("100");
    const description = "a".repeat(501);
    expect(problem({ description })).toContain("500");
    expect(problem({ description, readme: false })).toBeNull();
  });
});
