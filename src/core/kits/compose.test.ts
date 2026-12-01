import { describe, expect, it } from "vitest";
import type { LibraryItem } from "../library/item";
import { composeKit, isItemSource } from "./compose";
import type { KitEntry } from "./kit";
import { targetProblem } from "./targets";

const item = (
  type: LibraryItem["type"],
  slug: string,
  files: string[],
  targets: string[] = [],
): LibraryItem => {
  const id = `${type}/${slug}`;
  return {
    id,
    type,
    slug,
    name: slug.toUpperCase(),
    details: {
      id,
      type,
      name: slug.toUpperCase(),
      description: "",
      tags: [],
      targets,
      placeholders: [],
    },
    version: "1",
    files: files.map((path) => ({ path, sizeBytes: 1 })),
  };
};

const kit = (...items: KitEntry[]) => ({
  slug: "web-kit",
  details: { id: "web-kit", name: "Web kit", description: "", items },
});

const entry = (itemId: string, file: string, targetPath: string): KitEntry => ({
  itemId,
  file,
  targetPath,
});

describe("composeKit", () => {
  it("has nothing without choices", () => {
    expect(composeKit(null, [])).toBeNull();
  });

  it("puts everything together, and knows where each file comes from", () => {
    const composed = composeKit(kit(entry("rules/web", "CLAUDE.md", " CLAUDE.md ")), [
      item("design-system", "acme", ["README.md", "tokens.json"]),
      item("spec-template", "feature", ["feature.md"], ["docs/specs/FEATURE.md"]),
    ]);
    expect(composed?.problem).toBeNull();
    expect(composed?.kit.name).toBe("Web kit, ACME, FEATURE");
    const paths = composed?.kit.items.map(({ targetPath }) => targetPath.trim()) ?? [];
    expect(paths).toEqual([
      "CLAUDE.md",
      // Never the project's own README, and where settings are allowed.
      "docs/specs/design-system/README.md",
      "docs/specs/design-system/tokens.json",
      "docs/specs/FEATURE.md",
    ]);
    expect(paths.map(targetProblem)).toEqual([null, null, null, null]);
    expect(paths.map((path) => composed?.kitOf(path))).toEqual([
      "web-kit",
      "design-system/acme",
      "design-system/acme",
      "spec-template/feature",
    ]);
    expect(paths.map((path) => isItemSource(composed?.kitOf(path) ?? ""))).toEqual([
      false,
      true,
      true,
      true,
    ]);
  });

  it("uses a file only once if the kit has it already", () => {
    const composed = composeKit(kit(entry("design-system/acme", "a.md", "docs/design.md")), [
      item("design-system", "acme", ["a.md", "b.md"]),
    ]);
    expect(composed?.problem).toBeNull();
    expect(composed?.kit.items.map(({ targetPath }) => targetPath)).toEqual([
      "docs/design.md",
      "docs/specs/design-system/b.md",
    ]);
    expect(composed?.kitOf("docs/design.md")).toBe("web-kit");
  });

  it.each([
    ["the same path", "docs/specs/a.md"],
    ["another case", "Docs/Specs/A.md"],
    ["a file that would have to be a folder", "docs/specs"],
    ["a folder that would have to be a file", "docs/specs/a.md/b.md"],
  ])("finds %s in two choices", (_, path) => {
    const composed = composeKit(kit(entry("rules/web", "x.md", path)), [
      item("spec-template", "feature", ["a.md"]),
    ]);
    expect(composed?.problem).toContain("“Web kit” and “FEATURE” both use");
  });

  it("leaves problems in one kit to its preview", () => {
    const same = [entry("rules/a", "a.md", "A.md"), entry("rules/b", "b.md", "a.md")];
    expect(composeKit(kit(...same), [])?.problem).toBeNull();
  });

  it("finds choices that are empty, too large, or can't be tracked", () => {
    expect(composeKit(kit(), [])?.problem).toContain("no files");
    expect(composeKit(null, [item("spec-template", "none", [])])?.problem).toContain("no files");
    const many = Array.from({ length: 201 }, (_, index) => `${String(index)}.md`);
    expect(composeKit(null, [item("spec-template", "many", many)])?.problem).toContain("200");
    const long = item("spec-template", "x".repeat(100), ["a.md"]);
    expect(composeKit(null, [long])?.problem).toContain("too long");
  });
});
