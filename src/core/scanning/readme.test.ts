import { describe, expect, it } from "vitest";
import { summarizeMarkdown } from "./readme";

describe("summarizeMarkdown", () => {
  it("takes the first real paragraph and strips inline markdown", () => {
    const text = [
      "---",
      "title: x",
      "---",
      "# Title",
      "<!-- a",
      "comment -->",
      "![logo](logo.png)",
      '<p align="center">',
      "[ref]: https://example.com",
      "",
      "Use **DevLab** to [find](https://x) `projects` and _more_.",
      "Same paragraph.",
      "",
      "Next paragraph.",
    ].join("\n");
    expect(summarizeMarkdown(text)).toBe("Use DevLab to find projects and more. Same paragraph.");
  });

  it("skips code fences and horizontal rules", () => {
    expect(summarizeMarkdown("```\ncode here\n```\n---\nReal text")).toBe("Real text");
  });

  it("returns an empty string when there is no paragraph", () => {
    expect(summarizeMarkdown("# Only a heading\n\n## Another")).toBe("");
    expect(summarizeMarkdown("")).toBe("");
  });

  it("cuts long text at a word boundary near 200 characters", () => {
    const summary = summarizeMarkdown(`${"word ".repeat(60)}end`);
    expect(summary.length).toBeLessThanOrEqual(201);
    expect(summary.endsWith("word…")).toBe(true);
  });
});
