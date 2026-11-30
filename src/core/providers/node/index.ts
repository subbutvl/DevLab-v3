import { relDirname, relJoin } from "../../paths";
import type { StackInfo } from "../../types";
import type { DetectContext, StackProvider } from "../types";
import {
  dependenciesOf,
  detectFramework,
  frameworkIcon,
  hasWorkspaces,
  LOCKFILES,
  parsePackageJson,
  type PackageJson,
} from "./packageJson";

const MANIFEST = "package.json";

async function packageManager(ctx: DetectContext, roots: string[]): Promise<string> {
  // The stack's own folder first, then the project root (workspaces keep one lockfile).
  for (const root of roots) {
    for (const [file, manager] of LOCKFILES) {
      if (await ctx.exists(relJoin(root, file))) return manager;
    }
  }
  return "npm";
}

async function toStack(
  ctx: DetectContext,
  root: string,
  pkg: PackageJson,
  monorepo: boolean,
): Promise<StackInfo> {
  const dependencies = dependenciesOf(pkg);
  const usesTypeScript =
    dependencies.some((dep) => dep.name === "typescript") ||
    (await ctx.exists(relJoin(root, "tsconfig.json")));

  return {
    stack: "node",
    root,
    framework: detectFramework(dependencies),
    language: usesTypeScript ? "TypeScript" : "JavaScript",
    packageManager: await packageManager(ctx, root === "" ? [""] : [root, ""]),
    manifestName: pkg.name ?? null,
    manifestDescription: pkg.description ?? null,
    version: pkg.version ?? null,
    targetFramework: null,
    monorepo,
    scripts: pkg.scripts ?? {},
    dependencies,
  };
}

async function detect(ctx: DetectContext): Promise<StackInfo[] | null> {
  const manifests = ctx.markersFound
    .filter((marker) => marker === MANIFEST || marker.endsWith(`/${MANIFEST}`))
    .sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b));
  if (manifests.length === 0) return null;

  const parsed: { root: string; pkg: PackageJson }[] = [];
  for (const manifest of manifests) {
    const text = await ctx.readText(manifest);
    const pkg = text === null ? null : parsePackageJson(text);
    if (pkg) parsed.push({ root: relDirname(manifest), pkg });
  }
  if (parsed.length === 0) return null;

  // A workspace root is one project; its packages are not separate stacks.
  const top = parsed[0];
  if (top?.root === "") {
    const monorepo = hasWorkspaces(top.pkg) || (await ctx.exists("pnpm-workspace.yaml"));
    if (monorepo) return [await toStack(ctx, "", top.pkg, true)];
  }

  return Promise.all(parsed.map(({ root, pkg }) => toStack(ctx, root, pkg, false)));
}

export const nodeProvider: StackProvider = {
  id: "node",
  displayName: "Node.js",
  priority: 10,
  markers: [MANIFEST],
  artifactDirs: [
    "node_modules",
    "dist",
    "build",
    ".next",
    ".nuxt",
    ".turbo",
    ".vite",
    "out",
    "coverage",
  ],
  iconFor: (stack) => frameworkIcon(stack.framework),
  detect,
};
