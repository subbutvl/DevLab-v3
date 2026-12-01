import { describe, expect, it } from "vitest";
import { nodeProvider } from "./index";

/** Finds the package manager of each package.json, from files that are only in memory. */
async function managers(files: Record<string, object | string>) {
  const paths = Object.keys(files);
  const stacks = await nodeProvider.detect({
    projectPath: "/project",
    markersFound: paths.filter((path) => path.endsWith("package.json")),
    readText: (path) => {
      const file = files[path];
      return Promise.resolve(file === undefined ? null : JSON.stringify(file));
    },
    exists: (path) => Promise.resolve(paths.includes(path)),
  });
  return Object.fromEntries((stacks ?? []).map((stack) => [stack.root, stack.packageManager]));
}

describe("the package manager of a package in a subfolder", () => {
  const top = { name: "top", packageManager: "pnpm@11.25.0" };

  it("is the top folder's if it has none", async () => {
    const files = { "package.json": top, "web/package.json": { name: "web" } };
    expect(await managers(files)).toEqual({ "": "pnpm", web: "pnpm" });
  });

  it("is its own if it has one", async () => {
    const web = { name: "web", packageManager: "yarn@1.22.22" };
    const files = { "package.json": top, "web/package.json": web };
    expect(await managers(files)).toEqual({ "": "pnpm", web: "yarn" });
  });

  it("comes from a lockfile first", async () => {
    const files = {
      "package.json": top,
      "web/package.json": { name: "web" },
      "web/yarn.lock": "",
    };
    expect(await managers(files)).toEqual({ "": "pnpm", web: "yarn" });
  });

  it("never comes from another subfolder", async () => {
    const files = { "api/package.json": top, "web/package.json": { name: "web" } };
    expect(await managers(files)).toEqual({ api: "pnpm", web: "npm" });
  });
});
