import { describe, expect, it } from "vitest";
import {
  declaredManager,
  dependenciesOf,
  detectFramework,
  hasWorkspaces,
  parsePackageJson,
} from "./packageJson";

const deps = (...names: string[]) => names.map((name) => ({ name, version: "1", dev: false }));

describe("declaredManager", () => {
  it.each([
    ["pnpm@11.25.0", "pnpm"],
    ["yarn@1.22.22+sha512.abc", "yarn"],
    ["npm@11.19.0", "npm"],
    ["pnpm", "pnpm"],
    ["other@1.0.0", null],
    ["", null],
    ["@scope/pnpm@1", null],
    [undefined, null],
    [5, null],
  ])("%j → %s", (value, manager) => {
    const pkg = parsePackageJson(JSON.stringify({ name: "x", packageManager: value }));
    expect(pkg && declaredManager(pkg)).toBe(manager);
  });
});

describe("detectFramework (first match wins)", () => {
  it.each([
    [["react", "electron"], "Electron"],
    [["react", "next"], "Next.js"],
    [["vue", "nuxt"], "Nuxt"],
    [["@angular/core", "rxjs"], "Angular"],
    [["svelte", "@sveltejs/kit"], "SvelteKit"],
    [["svelte"], "Svelte"],
    [["vue"], "Vue"],
    [["expo", "react", "react-native"], "Expo"],
    [["react", "react-dom"], "React"],
    [["express"], "Node.js"],
    [[], "Node.js"],
  ])("%j → %s", (names, label) => {
    expect(detectFramework(deps(...names))).toBe(label);
  });
});

describe("parsePackageJson", () => {
  it("returns null for invalid JSON or non-objects", () => {
    expect(parsePackageJson("{ nope")).toBeNull();
    expect(parsePackageJson("[1, 2]")).toBeNull();
  });

  it("tolerates wrongly typed fields and a BOM", () => {
    const pkg = parsePackageJson(
      '\uFEFF{"name": 42, "scripts": {"a": "x", "b": 1}, "dependencies": "oops"}',
    );
    expect(pkg?.name).toBeUndefined();
    expect(pkg?.scripts).toEqual({ a: "x" });
    expect(pkg?.dependencies).toBeUndefined();
  });

  it("merges runtime and dev dependencies, sorted", () => {
    const pkg = parsePackageJson(
      '{"dependencies": {"zod": "4"}, "devDependencies": {"vite": "8", "@types/node": "26"}}',
    );
    expect(pkg && dependenciesOf(pkg)).toEqual([
      { name: "@types/node", version: "26", dev: true },
      { name: "vite", version: "8", dev: true },
      { name: "zod", version: "4", dev: false },
    ]);
  });

  it("recognizes both workspaces forms", () => {
    expect(hasWorkspaces({ workspaces: ["packages/*"] })).toBe(true);
    expect(hasWorkspaces({ workspaces: { packages: ["a"] } })).toBe(true);
    expect(hasWorkspaces({ workspaces: [] })).toBe(false);
    expect(hasWorkspaces({})).toBe(false);
  });
});
