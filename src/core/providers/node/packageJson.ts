import { z } from "zod";
import type { Dependency } from "../../types";

const stringRecord = z
  .record(z.string(), z.unknown())
  .transform((record) =>
    Object.fromEntries(
      Object.entries(record).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    ),
  );

/** Only the fields DevLab reads; anything malformed is treated as missing. */
const packageJsonSchema = z.object({
  name: z.string().optional().catch(undefined),
  version: z.string().optional().catch(undefined),
  description: z.string().optional().catch(undefined),
  scripts: stringRecord.optional().catch(undefined),
  dependencies: stringRecord.optional().catch(undefined),
  devDependencies: stringRecord.optional().catch(undefined),
  /** The Node.js versions it runs on, such as ">=20". */
  engines: z
    .object({ node: z.string().optional().catch(undefined) })
    .optional()
    .catch(undefined),
  /** Such as "pnpm@11.25.0". */
  packageManager: z.string().optional().catch(undefined),
  // npm/yarn/bun: an array of globs, or { packages: [...] }.
  workspaces: z.unknown().optional(),
});

export type PackageJson = z.infer<typeof packageJsonSchema>;

/** Returns null for invalid JSON or a non-object. */
export function parsePackageJson(text: string): PackageJson | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    return null;
  }
  const parsed = packageJsonSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export function hasWorkspaces(pkg: PackageJson): boolean {
  const { workspaces } = pkg;
  if (Array.isArray(workspaces)) return workspaces.length > 0;
  return typeof workspaces === "object" && workspaces !== null;
}

export function dependenciesOf(pkg: PackageJson): Dependency[] {
  const runtime = Object.entries(pkg.dependencies ?? {}).map(([name, version]) => ({
    name,
    version,
    dev: false,
  }));
  const dev = Object.entries(pkg.devDependencies ?? {}).map(([name, version]) => ({
    name,
    version,
    dev: true,
  }));
  return [...runtime, ...dev].sort(
    (a, b) => a.name.localeCompare(b.name) || Number(a.dev) - Number(b.dev),
  );
}

/** First match wins (SPEC-phase-1.md §7). */
const FRAMEWORKS: readonly [dependency: string, label: string][] = [
  ["electron", "Electron"],
  ["next", "Next.js"],
  ["nuxt", "Nuxt"],
  ["@angular/core", "Angular"],
  ["@sveltejs/kit", "SvelteKit"],
  ["svelte", "Svelte"],
  ["vue", "Vue"],
  ["expo", "Expo"],
  ["react", "React"],
];

export function detectFramework(dependencies: Dependency[]): string {
  const names = new Set(dependencies.map((dep) => dep.name));
  return FRAMEWORKS.find(([dependency]) => names.has(dependency))?.[1] ?? "Node.js";
}

const FRAMEWORK_ICONS: Readonly<Record<string, string>> = {
  Electron: "electron",
  "Next.js": "nextjs",
  Nuxt: "nuxt",
  Angular: "angular",
  SvelteKit: "svelte",
  Svelte: "svelte",
  Vue: "vue",
  Expo: "expo",
  React: "react",
};

export function frameworkIcon(framework: string | null): string {
  return FRAMEWORK_ICONS[framework ?? ""] ?? "nodejs";
}

/** From `packageManager`, such as "pnpm@11.25.0". Null if it's missing or unknown. */
export function declaredManager({ packageManager = "" }: PackageJson): string | null {
  const name = packageManager.split("@")[0] ?? "";
  return LOCKFILES.some(([, manager]) => manager === name) ? name : null;
}

/** Lockfile → package manager, in priority order. */
export const LOCKFILES: readonly [file: string, manager: string][] = [
  ["pnpm-lock.yaml", "pnpm"],
  ["yarn.lock", "yarn"],
  ["bun.lockb", "bun"],
  ["bun.lock", "bun"],
  ["package-lock.json", "npm"],
];
