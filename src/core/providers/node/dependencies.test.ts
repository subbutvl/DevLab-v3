import { describe, expect, it } from "vitest";
import { makeStack } from "@/test/factories";
import { nodeProvider } from "./index";
import { NPM_CHECK, nodeMajor, nodeRuntimes, npmCheck, npmRunCommands } from "./dependencies";

const out = (stdout: string, exitCode = 0, stderr = "") => ({ exitCode, stdout, stderr });

describe("nodeMajor", () => {
  it.each([
    ["18", 18],
    ["v20.11.1", 20],
    ["18.x", 18],
    [">=18.0.0", 18],
    [">=18 <21", 18],
    ["^20 || ^22", 20],
    ["^22 || ^20.19", 20],
    ["<20 || >=22", 22],
    ["~16.14", 16],
    ["lts/iron", 20],
    ["lts/Hydrogen", 18],
    ["0.12", 0],
  ])("reads %s as %s", (text, major) => {
    expect(nodeMajor(text)).toBe(major);
  });

  it.each(["node", "lts/*", "latest", "", "lts/unknown", "*"])(
    "doesn't name a version for %j",
    (text) => {
      expect(nodeMajor(text)).toBeNull();
    },
  );
});

describe("nodeRuntimes", () => {
  it("says when support ends, or that the version isn't known", () => {
    const runtimes = (runtimeVersion: string | null) => nodeRuntimes(makeStack({ runtimeVersion }));
    expect(runtimes("18")).toEqual([{ label: "Node.js 18", supportEnds: "2025-04-30" }]);
    expect(runtimes(">=24")).toEqual([{ label: "Node.js 24", supportEnds: "2028-04-30" }]);
    expect(runtimes("0.10")).toEqual([{ label: "Node.js 0", supportEnds: "2016-12-31" }]);
    expect(runtimes("99")).toEqual([{ label: "Node.js 99", supportEnds: null }]);
    expect(runtimes("lts/*")).toEqual([]);
    expect(runtimes(null)).toEqual([]);
  });
});

describe("the runtime version that a project asks for", () => {
  async function versions(files: Record<string, string>) {
    const paths = Object.keys(files);
    const stacks = await nodeProvider.detect({
      projectPath: "/p",
      markersFound: paths.filter((path) => path.endsWith("package.json")),
      readText: (path) => Promise.resolve(files[path] ?? null),
      exists: (path) => Promise.resolve(paths.includes(path)),
    });
    return Object.fromEntries((stacks ?? []).map((stack) => [stack.root, stack.runtimeVersion]));
  }

  it("comes from .nvmrc, then .node-version, then engines", async () => {
    const pkg = JSON.stringify({ name: "a", engines: { node: ">=20" } });
    expect(await versions({ "package.json": pkg })).toEqual({ "": ">=20" });
    expect(await versions({ "package.json": pkg, ".node-version": "22.1.0\n" })).toEqual({
      "": "22.1.0",
    });
    expect(
      await versions({ "package.json": pkg, ".node-version": "22", ".nvmrc": "v18\r\nmore" }),
    ).toEqual({ "": "v18" });
  });

  it("is the stack's own, then the project's", async () => {
    const files = {
      "package.json": JSON.stringify({ name: "top", workspaces: [] }),
      "web/package.json": JSON.stringify({ name: "web" }),
      ".nvmrc": "20",
    };
    expect(await versions(files)).toEqual({ "": "20", web: "20" });
    expect(await versions({ ...files, "web/.nvmrc": "22" })).toEqual({ "": "20", web: "22" });
  });

  it("is null without one, and ignores engines that aren't text", async () => {
    const pkg = JSON.stringify({ name: "a", engines: { node: 20 } });
    expect(await versions({ "package.json": pkg })).toEqual({ "": null });
    expect(await versions({ "package.json": pkg, ".nvmrc": "  \n" })).toEqual({ "": null });
  });
});

describe("npmCheck", () => {
  it("checks npm projects and says that others can't be checked yet", () => {
    expect(npmCheck(makeStack({ packageManager: "npm" }))).toBe(NPM_CHECK);
    expect(npmCheck(makeStack({ packageManager: "pnpm" }))).toEqual({
      unsupported: "pnpm projects can't be checked yet. npm projects can.",
    });
    expect(npmCheck(makeStack({ packageManager: "yarn" }))).toEqual({
      unsupported: "Yarn projects can't be checked yet. npm projects can.",
    });
  });
});

describe("reading npm's answers", () => {
  it("counts nothing outdated when npm writes nothing", () => {
    expect(NPM_CHECK.read(out(""), out('{"vulnerabilities":{}}'))).toEqual({
      ok: true,
      outdated: [],
      vulnerable: [],
    });
  });

  it("uses the first place of a package that a workspace lists twice", () => {
    const outdated = JSON.stringify({
      react: [
        { current: "18.2.0", wanted: "18.3.1", latest: "19.2.0", type: "dependencies" },
        { current: "18.3.1", wanted: "18.3.1", latest: "19.2.0", type: "dependencies" },
      ],
    });
    const report = NPM_CHECK.read(out(outdated, 1), out('{"vulnerabilities":{}}'));
    expect(report.ok && report.outdated).toEqual([
      {
        name: "react",
        current: "18.2.0",
        wanted: "18.3.1",
        latest: "19.2.0",
        dev: false,
        major: true,
      },
    ]);
  });

  it("keeps only advisories, not the packages a vulnerability comes through", () => {
    const audit = JSON.stringify({
      vulnerabilities: {
        app: { name: "app", severity: "moderate", isDirect: false, via: ["lodash"] },
      },
    });
    const report = NPM_CHECK.read(out("{}"), out(audit, 1));
    expect(report.ok && report.vulnerable).toEqual([
      { name: "app", version: null, severity: "moderate", direct: false, advisories: [] },
    ]);
  });

  it("says what went wrong when npm doesn't answer with JSON", () => {
    expect(NPM_CHECK.read(out("not json", 1, "npm error network"), out("{}"))).toEqual({
      ok: false,
      message: "npm outdated didn't answer.",
      detail: "npm error network\nIt ended with 1.",
    });
    expect(NPM_CHECK.read(out("{}"), out("", 1))).toEqual({
      ok: false,
      message: "npm audit didn't answer.",
      detail: "It ended with 1.",
    });
  });

  it("reads npm's own error, such as without the network", () => {
    const error = JSON.stringify({ error: { code: "ENOTFOUND", summary: "request failed" } });
    expect(NPM_CHECK.read(out(error, 1), out(error, 1))).toEqual({
      ok: false,
      message: "request failed",
      detail: "ENOTFOUND",
    });
  });
});

describe("npmRunCommands", () => {
  it("runs the build and test scripts that npm projects have", () => {
    const scripts = { build: "vite build", test: "vitest", dev: "vite" };
    expect(npmRunCommands(makeStack({ scripts }))).toEqual({
      tool: "npm",
      kinds: ["build", "test"],
    });
    expect(npmRunCommands(makeStack({ packageManager: "npm", scripts: { test: "x" } }))).toEqual({
      tool: "npm",
      kinds: ["test"],
    });
  });

  it("says why it can't run, without a script or with another package manager", () => {
    expect(npmRunCommands(makeStack({ scripts: { dev: "vite" } }))).toEqual({
      unsupported: "It has no build or test script.",
    });
    const pnpm = npmRunCommands(makeStack({ packageManager: "pnpm", scripts: { build: "x" } }));
    expect(pnpm).toEqual({ unsupported: "pnpm projects can't run builds yet. npm projects can." });
  });
});
