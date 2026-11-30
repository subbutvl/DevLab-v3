import { describe, expect, it } from "vitest";
import { parseLines, resolveApp, type LaunchApp } from "./apps";
import { scanFilters } from "./scanning/pipeline";
import {
  DEFAULT_PREFERENCES,
  MAX_IGNORE_PATTERNS,
  preferencesSchema,
  validateIgnorePatterns,
} from "./preferences";
import { defaultImportWorkspace } from "./workspaces";

const app = (id: string, overrides: Partial<LaunchApp> = {}): LaunchApp => ({
  id,
  label: id,
  kind: "editor",
  custom: false,
  installed: true,
  command: null,
  ...overrides,
});

describe("resolveApp", () => {
  const apps = [
    app("missing", { installed: false }),
    app("code"),
    app("cursor"),
    app("term", { kind: "terminal" }),
  ];

  it.each([
    [["cursor", "code"], "cursor"], // the project's choice comes before the default
    [[null, "cursor"], "cursor"],
    [["missing", "cursor"], "cursor"],
    [["removed", "missing"], "code"],
    [["term"], "code"], // a terminal is never used as an editor
    [[], "code"],
  ])("%j → %s", (preferred, expected) => {
    expect(resolveApp(apps, "editor", preferred)?.id).toBe(expected);
  });

  it("returns null when nothing is installed", () => {
    expect(resolveApp([app("missing", { installed: false })], "editor", ["missing"])).toBeNull();
  });
});

describe("parseLines", () => {
  it("makes one entry per line and keeps spaces inside", () => {
    expect(parseLines("--new window\r\n\n  {path}  \n")).toEqual(["--new window", "{path}"]);
  });
});

describe("ignore patterns", () => {
  it.each([
    [["archive", "*-backup", "old*"], null],
    [["a/b"], /without slashes/],
    [["a\\b"], /without slashes/],
    [[".."], /without slashes/],
    [["*"], /every folder/],
    [["**"], /every folder/],
    [[""], /every folder/],
    [["x".repeat(101)], /characters/],
    [Array.from({ length: MAX_IGNORE_PATTERNS + 1 }, () => "x"), /at most/],
  ])("checks %j", (patterns, message) => {
    const result = validateIgnorePatterns(patterns);
    if (message === null) expect(result).toBeNull();
    else expect(result).toMatch(message);
  });

  it("fits within Rust's limit together with the built-in folders", () => {
    const patterns = Array.from({ length: MAX_IGNORE_PATTERNS }, (_, i) => `x${String(i)}`);
    expect(scanFilters(undefined, patterns).skipDirs.length).toBeLessThanOrEqual(256);
  });
});

describe("preferencesSchema", () => {
  it("uses defaults for missing and damaged parts only", () => {
    expect(preferencesSchema.parse({})).toEqual(DEFAULT_PREFERENCES);
    const damaged = { dateFormat: "absolute", defaultEditorId: 5, ignorePatterns: ["ok", "a/b"] };
    expect(preferencesSchema.parse(damaged)).toEqual({
      ...DEFAULT_PREFERENCES,
      dateFormat: "absolute",
    });
  });
});

describe("defaultImportWorkspace", () => {
  const work = { id: "w", name: "Work" };
  const personal = { id: "p", name: "personal" };

  it("uses the chosen one, then Personal, then the first", () => {
    expect(defaultImportWorkspace([work, personal], "w")).toBe(work);
    expect(defaultImportWorkspace([work, personal], "deleted")).toBe(personal);
    expect(defaultImportWorkspace([work], null)).toBe(work);
    const none: (typeof work)[] = [];
    expect(defaultImportWorkspace(none, null)).toBeUndefined();
  });
});
