import { describe, expect, it } from "vitest";
import { afterRename, isAtOrInside, validateFileName } from "./names";

// The same names as in src-tauri/src/file_edits_tests.rs.
describe("validateFileName", () => {
  it.each([
    "a",
    "a.b",
    ".env",
    ".gitignore",
    "über.md",
    "CONSOLE",
    "com10",
    "COM",
    "nul1",
    "a b",
    "a".repeat(120),
  ])("accepts %j", (name) => {
    expect(validateFileName(name)).toBeNull();
  });

  it.each([
    "",
    ".",
    "..",
    "a/b",
    "a\\b",
    "a:b",
    "a*",
    "a?",
    'a"',
    "<a",
    "a>",
    "a|b",
    "a\nb",
    "a\0",
    "a.",
    "a ",
    " a",
    "CON",
    "con.txt",
    "NUL .txt",
    "aux",
    "PRN.a.b",
    "COM1",
    "lpt9.md",
    "COM¹",
    "COM0",
    "CONIN$",
    ".git",
    ".GIT",
    "git~1",
    "a".repeat(121),
  ])("refuses %j", (name) => {
    expect(validateFileName(name)).not.toBeNull();
  });
});

describe("paths after a change", () => {
  it("knows what is inside a folder", () => {
    expect(isAtOrInside("a/b", "a")).toBe(true);
    expect(isAtOrInside("a", "a")).toBe(true);
    expect(isAtOrInside("ab", "a")).toBe(false);
    expect(isAtOrInside("a", "")).toBe(true);
  });

  it("follows a rename", () => {
    expect(afterRename("src/a.ts", "src", "lib")).toBe("lib/a.ts");
    expect(afterRename("src/a.ts", "src/a.ts", "src/b.ts")).toBe("src/b.ts");
    expect(afterRename("src2/a.ts", "src", "lib")).toBe("src2/a.ts");
  });
});
