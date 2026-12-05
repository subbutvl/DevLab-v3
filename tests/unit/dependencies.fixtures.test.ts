import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DOTNET_CHECK } from "@/core/providers/dotnet/dependencies";
import { NPM_CHECK } from "@/core/providers/node/dependencies";
import type { ToolOutput } from "@/core/providers/types";

/** Real output of npm 11 and the .NET 11 SDK, with local paths replaced (SPEC-phase-7.md §9). */
const DEPS = resolve(import.meta.dirname, "../fixtures/deps");

const output = (file: string | null, exitCode = 0, stderr = ""): ToolOutput => ({
  exitCode,
  stdout: file === null ? "" : readFileSync(resolve(DEPS, file), "utf8"),
  stderr,
});

describe("npm's answers", () => {
  it("lists outdated and vulnerable packages, also when both exit with 1", () => {
    const report = NPM_CHECK.read(output("npm-outdated.json", 1), output("npm-audit.json", 1));
    expect(report).toEqual({
      ok: true,
      outdated: [
        {
          name: "lodash",
          current: "4.17.20",
          wanted: "4.17.20",
          latest: "4.18.1",
          dev: false,
          major: false,
        },
        {
          name: "typescript",
          current: "4.9.5",
          wanted: "4.9.5",
          latest: "7.0.2",
          dev: true,
          major: true,
        },
      ],
      vulnerable: [
        {
          name: "lodash",
          version: null,
          severity: "high",
          direct: true,
          advisories: [
            {
              title: "Command Injection in lodash",
              url: "https://github.com/advisories/GHSA-35jh-r3h4-6jhm",
            },
            {
              title: "Regular Expression Denial of Service (ReDoS) in lodash",
              url: "https://github.com/advisories/GHSA-29mw-wpgm-hmr9",
            },
            {
              title: "lodash vulnerable to Code Injection via `_.template` imports key names",
              url: "https://github.com/advisories/GHSA-r5fr-rjxr-66jc",
            },
            {
              title:
                "Lodash has Prototype Pollution Vulnerability in `_.unset`, `_.omit`, and `_.pullAt` functions",
              url: "https://github.com/advisories/GHSA-xxjr-mmjv-4gpg",
            },
          ],
        },
      ],
    });
  });

  it("compares with the wanted version when nothing is installed", () => {
    const report = NPM_CHECK.read(
      output("npm-outdated-not-installed.json", 1),
      output("npm-audit.json", 1),
    );
    // minimist's wanted version is already the latest.
    expect(report.ok && report.outdated).toEqual([
      {
        name: "lodash",
        current: null,
        wanted: "4.17.20",
        latest: "4.18.1",
        dev: false,
        major: false,
      },
    ]);
  });

  it("says why when there's no lockfile", () => {
    const report = NPM_CHECK.read(
      output("npm-outdated.json", 1),
      output("npm-audit-no-lockfile.json", 1, "npm error code ENOLOCK"),
    );
    expect(report).toEqual({
      ok: false,
      message: "This command requires an existing lockfile.",
      detail:
        "ENOLOCK\nTry creating one first with: npm i --package-lock-only\nOriginal error: loadVirtual requires existing shrinkwrap file",
    });
  });
});

describe(".NET's answers", () => {
  it("lists outdated and vulnerable packages", () => {
    const report = DOTNET_CHECK.read(
      output("dotnet-outdated.json"),
      output("dotnet-vulnerable.json"),
    );
    expect(report).toEqual({
      ok: true,
      outdated: [
        {
          name: "Newtonsoft.Json",
          current: "12.0.1",
          wanted: "12.0.1",
          latest: "13.0.4",
          dev: null,
          major: true,
        },
      ],
      vulnerable: [
        {
          name: "Newtonsoft.Json",
          version: "12.0.1",
          severity: "high",
          direct: true,
          advisories: [
            {
              title: "GHSA-5crp-9r3c-p9vr",
              url: "https://github.com/advisories/GHSA-5crp-9r3c-p9vr",
            },
          ],
        },
      ],
    });
  });

  it("says why when the project wasn't restored", () => {
    const report = DOTNET_CHECK.read(
      output("dotnet-no-assets.json", 1),
      output("dotnet-no-assets.json", 1),
    );
    expect(report).toEqual({
      ok: false,
      message:
        "No assets file was found for `/work/dn2/dn.csproj`. Run restore before running this command.",
      detail: null,
    });
  });
});
