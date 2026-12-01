import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { providerFor } from "@/core/providers/registry";
import { detectProject, scanFilters } from "@/core/scanning/pipeline";
import type { ProjectDraft, StackInfo } from "@/core/types";
import { FIXTURES, fixtureCandidate, nodeScanIO } from "./fixtures";

function detect(name: string): Promise<ProjectDraft> {
  return detectProject(fixtureCandidate(name), nodeScanIO);
}

/** The fields each fixture test asserts; the rest are checked where they matter. */
function summary(stack: StackInfo) {
  return {
    stack: stack.stack,
    root: stack.root,
    framework: stack.framework,
    language: stack.language,
    packageManager: stack.packageManager,
  };
}

describe("fixtures (SPEC-phase-1.md §7)", () => {
  it("keeps markers.json in sync with the providers (the Rust test reads it)", () => {
    const shared = z
      .array(z.string())
      .parse(JSON.parse(readFileSync(join(FIXTURES, "markers.json"), "utf8")));
    expect([...scanFilters().markers].sort()).toEqual([...shared].sort());
  });

  it("vite-react-ts → node / React / TypeScript / npm", async () => {
    const draft = await detect("vite-react-ts");
    expect(draft.stacks.map(summary)).toEqual([
      {
        stack: "node",
        root: "",
        framework: "React",
        language: "TypeScript",
        packageManager: "npm",
      },
    ]);
    expect(draft.primaryStack).toBe("node");
    expect(draft.name).toBe("vite-react-ts");
    expect(draft.description).toBe("A small React app built with Vite for testing.");
    expect(draft.stacks[0]?.scripts).toEqual({ dev: "vite", build: "tsc -b && vite build" });
    expect(draft.stacks[0]?.dependencies).toContainEqual({
      name: "typescript",
      version: "~5.8.0",
      dev: true,
    });
  });

  it("expo-app → node / Expo / TypeScript", async () => {
    const draft = await detect("expo-app");
    expect(draft.stacks.map(summary)).toEqual([
      {
        stack: "node",
        root: "",
        framework: "Expo",
        language: "TypeScript",
        // From package.json, because there's no lockfile.
        packageManager: "yarn",
      },
    ]);
    expect(draft.description).toBe("A small Expo app for testing.");
    expect(draft.stacks.flatMap((stack) => providerFor(stack.stack)?.iconFor(stack))).toEqual([
      "expo",
    ]);
  });

  it("next-pnpm → node / Next.js / pnpm, description from package.json", async () => {
    const draft = await detect("next-pnpm");
    expect(draft.stacks.map(summary)).toEqual([
      {
        stack: "node",
        root: "",
        framework: "Next.js",
        language: "JavaScript",
        // The lockfile comes before "yarn" in package.json.
        packageManager: "pnpm",
      },
    ]);
    expect(draft.stacks[0]?.version).toBe("1.2.3");
    expect(draft.description).toBe("A Next.js site");
  });

  it("fullstack → two node stacks in frontend/ and backend/", async () => {
    const draft = await detect("fullstack");
    expect(draft.stacks.map(summary)).toEqual([
      {
        stack: "node",
        root: "backend",
        framework: "Node.js",
        language: "JavaScript",
        packageManager: "npm",
      },
      {
        stack: "node",
        root: "frontend",
        framework: "React",
        language: "JavaScript",
        packageManager: "npm",
      },
    ]);
    expect(draft.description).toBe("Express API");
  });

  it("dotnet-sln → ASP.NET Core first, two csproj entries", async () => {
    const draft = await detect("dotnet-sln");
    expect(draft.primaryStack).toBe("dotnet");
    expect(draft.stacks.map(summary)).toEqual([
      {
        stack: "dotnet",
        root: "src/WebApi",
        framework: "ASP.NET Core",
        language: "C#",
        packageManager: "nuget",
      },
      {
        stack: "dotnet",
        root: "src/ClassLib",
        framework: "Class Library",
        language: "C#",
        packageManager: "nuget",
      },
    ]);
    const [web, lib] = draft.stacks;
    expect(web?.targetFramework).toBe("net8.0");
    expect(web?.manifestName).toBe("WebApi");
    expect(web?.dependencies).toEqual([
      { name: "Serilog.AspNetCore", version: "8.0.1", dev: false },
      { name: "Swashbuckle.AspNetCore", version: "6.6.2", dev: false },
    ]);
    expect(lib?.manifestName).toBe("Shop.Core");
  });

  it("tauri-react → tauri (primary) + node / React", async () => {
    const draft = await detect("tauri-react");
    expect(draft.primaryStack).toBe("tauri");
    expect(draft.stacks.map(summary)).toEqual([
      {
        stack: "tauri",
        root: "src-tauri",
        framework: "Tauri",
        language: "Rust",
        packageManager: "cargo",
      },
      {
        stack: "node",
        root: "",
        framework: "React",
        language: "TypeScript",
        packageManager: "pnpm",
      },
    ]);
    expect(draft.stacks[0]?.version).toBe("2.1.0");
    expect(draft.stacks[0]?.manifestName).toBe("Tauri React");
    expect(draft.description).toBe("A Tauri App");
  });

  it("pnpm-monorepo → one node stack marked monorepo", async () => {
    const draft = await detect("pnpm-monorepo");
    expect(draft.stacks.map(summary)).toEqual([
      {
        stack: "node",
        root: "",
        framework: "Node.js",
        language: "TypeScript",
        packageManager: "pnpm",
      },
    ]);
    expect(draft.stacks[0]?.monorepo).toBe(true);
    expect(draft.stacks[0]?.manifestName).toBe("acme-monorepo");
  });

  it("git-only-docs → no stacks (shown as Other)", async () => {
    const draft = await detect("git-only-docs");
    expect(draft.stacks).toEqual([]);
    expect(draft.primaryStack).toBeNull();
    expect(draft.hasGit).toBe(true);
    expect(draft.description).toBe("Plain documentation with no manifest.");
  });

  it("nested-repos → outer and inner are detected separately", async () => {
    const outer = await detect("nested-repos");
    expect(outer.stacks[0]).toMatchObject({ root: "", framework: "Vue" });
    // libs/submodule is two levels deep, so it belongs to the outer project.
    expect(outer.stacks.map((stack) => stack.root)).toEqual(["", "libs/submodule"]);

    const inner = await detect("nested-repos/vendor/deep/inner");
    expect(inner.stacks.map(summary)).toEqual([
      {
        stack: "node",
        root: "",
        framework: "Svelte",
        language: "JavaScript",
        packageManager: "npm",
      },
    ]);
    expect(inner.hasGit).toBe(true);
  });
});
