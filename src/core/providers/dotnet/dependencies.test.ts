import { describe, expect, it } from "vitest";
import { makeStack } from "@/test/factories";
import { DOTNET_CHECK, dotnetRuntime, dotnetRuntimes } from "./dependencies";

const out = (stdout: string, exitCode = 0, stderr = "") => ({ exitCode, stdout, stderr });

describe("dotnetRuntime", () => {
  it.each([
    ["net8.0", ".NET 8", "2026-11-10"],
    ["net10.0", ".NET 10", "2028-11-14"],
    ["net8.0-windows10.0.19041.0", ".NET 8", "2026-11-10"],
    ["NET6.0", ".NET 6", "2024-11-12"],
    ["net5.0", ".NET 5", "2022-05-10"],
    ["netcoreapp3.1", ".NET Core 3.1", "2022-12-13"],
    ["netcoreapp2.1", ".NET Core 2.1", "2021-08-21"],
    ["net461", ".NET Framework 4.6.1", "2022-04-26"],
    ["net45", ".NET Framework 4.5", "2016-01-12"],
  ])("knows %s", (moniker, label, supportEnds) => {
    expect(dotnetRuntime(moniker)).toEqual({ label, supportEnds });
  });

  it("doesn't know versions after its table, and leaves out what isn't a runtime", () => {
    expect(dotnetRuntime("net12.0")).toEqual({ label: ".NET 12", supportEnds: null });
    expect(dotnetRuntime("netcoreapp9.9")).toEqual({ label: ".NET Core 9.9", supportEnds: null });
    // Supported for as long as Windows is.
    expect(dotnetRuntime("net48")).toBeNull();
    expect(dotnetRuntime("net472")).toBeNull();
    expect(dotnetRuntime("netstandard2.0")).toBeNull();
    expect(dotnetRuntime("")).toBeNull();
  });

  it("lists each runtime of several target frameworks once", () => {
    const stack = makeStack({
      stack: "dotnet",
      targetFramework: "net8.0;net8.0-windows;netstandard2.0;net10.0",
    });
    expect(dotnetRuntimes(stack).map((runtime) => runtime.label)).toEqual([".NET 8", ".NET 10"]);
    expect(dotnetRuntimes(makeStack({ stack: "dotnet", targetFramework: null }))).toEqual([]);
  });
});

const list = (frameworks: object[], extra: object = {}) =>
  JSON.stringify({ version: 1, projects: [{ path: "a.csproj", frameworks }], ...extra });

describe("reading .NET's answers", () => {
  it("lists a transitive vulnerable package once, and direct wins", () => {
    const vulnerable = list([
      {
        framework: "net8.0",
        topLevelPackages: [],
        transitivePackages: [
          {
            id: "System.Text.Json",
            resolvedVersion: "8.0.0",
            vulnerabilities: [
              { severity: "Moderate", advisoryurl: "https://example.com/advisories/A" },
              { severity: "Critical", advisoryurl: "https://example.com/advisories/B" },
            ],
          },
        ],
      },
      {
        framework: "net9.0",
        transitivePackages: [
          {
            id: "System.Text.Json",
            resolvedVersion: "8.0.0",
            vulnerabilities: [{ severity: "Moderate", advisoryurl: "https://example.com/A" }],
          },
        ],
      },
    ]);
    const report = DOTNET_CHECK.read(out(list([])), out(vulnerable));
    expect(report.ok && report.vulnerable).toEqual([
      {
        name: "System.Text.Json",
        version: "8.0.0",
        severity: "critical",
        direct: false,
        advisories: [
          { title: "A", url: "https://example.com/advisories/A" },
          { title: "B", url: "https://example.com/advisories/B" },
        ],
      },
    ]);
  });

  it("skips a latest version that isn't a version", () => {
    const outdated = list([
      {
        framework: "net8.0",
        topLevelPackages: [
          {
            id: "Private.Pkg",
            resolvedVersion: "1.0.0",
            latestVersion: "Not found at the sources",
          },
          { id: "Same", resolvedVersion: "2.0.0", latestVersion: "2.0.0" },
        ],
      },
    ]);
    const report = DOTNET_CHECK.read(out(outdated), out(list([])));
    expect(report.ok && report.outdated).toEqual([]);
  });

  it("ignores warnings and reports errors", () => {
    const warning = list([], { problems: [{ level: "warning", text: "A source is slow." }] });
    expect(DOTNET_CHECK.read(out(warning), out(warning)).ok).toBe(true);
    const errors = list([], {
      problems: [
        { level: "error", text: "First problem." },
        { level: "error", text: "Second problem." },
      ],
    });
    expect(DOTNET_CHECK.read(out(list([])), out(errors, 1))).toEqual({
      ok: false,
      message: "First problem.",
      detail: "Second problem.",
    });
  });

  it("says what went wrong when .NET doesn't answer with JSON", () => {
    const old = out("", 1, "Unrecognized command or argument '--no-restore'.");
    expect(DOTNET_CHECK.read(old, old)).toEqual({
      ok: false,
      message: ".NET couldn't list the outdated packages.",
      detail: "Unrecognized command or argument '--no-restore'.\nIt ended with 1.",
    });
  });
});
