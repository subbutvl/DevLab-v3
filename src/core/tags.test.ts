import { describe, expect, it } from "vitest";
import { normalizeTag, tagsInUse, validateTag, withTag, withoutTag } from "./tags";

describe("tags", () => {
  it("cleans up what was typed", () => {
    expect(normalizeTag("  side   project\t", [])).toBe("side project");
    expect(normalizeTag("a​b‮c", [])).toBe("a b c"); // invisible characters
    expect(normalizeTag(" \n ", [])).toBeNull();
  });

  it("keeps the spelling that is already in use", () => {
    expect(normalizeTag("REACT", ["React"])).toBe("React");
  });

  it("limits the length", () => {
    expect(validateTag("x".repeat(30))).toBeNull();
    expect(validateTag("x".repeat(31))).toBe("Use at most 30 characters.");
    expect(validateTag(null)).toBe("Enter a tag.");
  });

  it("adds and removes tags without regard to case", () => {
    expect(withTag(["b"], "a")).toEqual(["a", "b"]);
    expect(withTag(["Work"], "work")).toEqual(["Work"]);
    expect(withoutTag(["Work", "x"], "work")).toEqual(["x"]);
  });

  it("lists every tag in use once", () => {
    expect(tagsInUse([{ tags: ["b", "A"] }, { tags: ["a", "c"] }])).toEqual(["A", "b", "c"]);
  });
});
