import { basename, relDirname } from "../../paths";
import type { StackInfo } from "../../types";
import type { DetectContext, StackProvider } from "../types";
import { dotnetCheck, dotnetRuntimes } from "./dependencies";
import {
  dotnetFramework,
  frameworkRank,
  isProjectFile,
  parseMsBuildProject,
  solutionProjects,
} from "./msbuild";

/** Guards against huge solutions; each project costs one file read. */
const MAX_PROJECTS = 50;

async function projectFiles(ctx: DetectContext): Promise<string[]> {
  const found = new Map<string, string>();
  const add = (path: string) => {
    const key = path.toLowerCase();
    if (!found.has(key)) found.set(key, path);
  };

  ctx.markersFound.filter(isProjectFile).forEach(add);

  // Solutions at the project root can point at projects deeper than the scanner looks.
  for (const sln of ctx.markersFound.filter((m) => /^[^/]+\.slnx?$/i.test(m))) {
    const text = await ctx.readText(sln);
    if (text !== null) solutionProjects(sln, text).forEach(add);
  }
  return [...found.values()].slice(0, MAX_PROJECTS);
}

async function detect(ctx: DetectContext): Promise<StackInfo[] | null> {
  const stacks: StackInfo[] = [];
  for (const file of await projectFiles(ctx)) {
    const text = await ctx.readText(file);
    if (text === null) continue;
    const project = parseMsBuildProject(text);
    stacks.push({
      stack: "dotnet",
      root: relDirname(file),
      framework: dotnetFramework(project),
      language: file.toLowerCase().endsWith(".fsproj") ? "F#" : "C#",
      packageManager: "nuget",
      manifestName: project.assemblyName ?? basename(file).replace(/\.(cs|fs)proj$/i, ""),
      manifestDescription: null,
      version: null,
      targetFramework: project.targetFramework,
      runtimeVersion: null,
      monorepo: false,
      scripts: {},
      dependencies: project.packages,
    });
  }
  if (stacks.length === 0) return null;

  return stacks.sort(
    (a, b) =>
      frameworkRank(a.framework ?? "") - frameworkRank(b.framework ?? "") ||
      a.root.localeCompare(b.root),
  );
}

export const dotnetProvider: StackProvider = {
  id: "dotnet",
  displayName: ".NET",
  priority: 20,
  markers: ["*.sln", "*.slnx", "*.csproj", "*.fsproj", "global.json"],
  artifactDirs: ["bin", "obj"],
  iconFor: () => "dotnet",
  detect,
  runtimes: dotnetRuntimes,
  dependencyCheck: dotnetCheck,
  runCommands: () => ({ tool: "dotnet", kinds: ["build", "test"] }),
};
