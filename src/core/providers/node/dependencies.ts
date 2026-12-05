import { z } from "zod";
import { relJoin } from "../../paths";
import type { StackInfo } from "../../types";
import { isMajorUpdate, parseJson, severityOf, toolFailed } from "../packageReports";
import type {
  DependencyCheck,
  DependencyReport,
  DetectContext,
  OutdatedPackage,
  RunSupport,
  RuntimeUse,
  ToolOutput,
  VulnerablePackage,
} from "../types";

/** Node.js versions and npm checks (SPEC-phase-7.md §9). */

/** When each Node.js major version's support ends, as of 2026-12. */
const SUPPORT_ENDS: Record<number, string> = {
  4: "2018-04-30",
  5: "2016-06-30",
  6: "2019-04-30",
  7: "2017-06-30",
  8: "2019-12-31",
  9: "2018-06-30",
  10: "2021-04-30",
  11: "2019-06-01",
  12: "2022-04-30",
  13: "2020-06-01",
  14: "2023-04-30",
  15: "2021-06-01",
  16: "2023-09-11",
  17: "2022-06-01",
  18: "2025-04-30",
  19: "2023-06-01",
  20: "2026-04-30",
  21: "2024-06-01",
  22: "2027-04-30",
  23: "2025-06-01",
  24: "2028-04-30",
  25: "2026-06-01",
  26: "2029-04-30",
};

/** 0.x versions. */
const ANCIENT = "2016-12-31";

/** `lts/<name>` in `.nvmrc`. */
const LTS_NAMES: Record<string, number> = {
  argon: 4,
  boron: 6,
  carbon: 8,
  dubnium: 10,
  erbium: 12,
  fermium: 14,
  gallium: 16,
  hydrogen: 18,
  iron: 20,
  jod: 22,
  krypton: 24,
};

const MAX_VERSION_TEXT = 100;

/** `.nvmrc` or `.node-version` in the stack's folder, then the project's; then `engines`. */
export async function readRuntimeVersion(
  ctx: DetectContext,
  root: string,
  engines: string | undefined,
): Promise<string | null> {
  const folders = root === "" ? [""] : [root, ""];
  for (const folder of folders) {
    for (const file of [".nvmrc", ".node-version"]) {
      const text = await ctx.readText(relJoin(folder, file));
      const line = text?.split(/\r?\n/)[0]?.trim();
      if (line) return line.slice(0, MAX_VERSION_TEXT);
    }
  }
  const range = engines?.trim();
  return range ? range.slice(0, MAX_VERSION_TEXT) : null;
}

/**
 * The lowest major version that the text allows: "v18.17.0", "18.x", ">=18 <21",
 * "^20 || ^22", "lts/iron". Null for "node", "lts/*" or anything else, which always mean
 * a current version.
 */
export function nodeMajor(text: string): number | null {
  const lower = text.trim().toLowerCase();
  const lts = /^lts\/([a-z]+)$/.exec(lower)?.[1];
  if (lts !== undefined) return LTS_NAMES[lts] ?? null;
  const majors = lower
    .split("||")
    .map((part) => part.trim())
    .filter((part) => !part.startsWith("<"))
    .map((part) => /^[\s>=^~v]*(\d+)/.exec(part)?.[1])
    .filter((major) => major !== undefined)
    .map(Number);
  return majors.length === 0 ? null : Math.min(...majors);
}

export function nodeRuntimes(stack: StackInfo): RuntimeUse[] {
  const major = stack.runtimeVersion === null ? null : nodeMajor(stack.runtimeVersion);
  if (major === null) return [];
  return [
    {
      label: `Node.js ${major}`,
      supportEnds: major === 0 ? ANCIENT : (SUPPORT_ENDS[major] ?? null),
    },
  ];
}

const errorSchema = z.object({
  error: z.object({
    code: z.string().optional().catch(undefined),
    summary: z.string().optional().catch(undefined),
    detail: z.string().optional().catch(undefined),
  }),
});

const outdatedEntry = z.object({
  current: z.string().optional().catch(undefined),
  wanted: z.string().optional().catch(undefined),
  latest: z.string().optional().catch(undefined),
  type: z.string().optional().catch(undefined),
});

/** In a workspace, one package can be listed once for each place that uses it. */
const outdatedSchema = z.record(z.string(), z.union([outdatedEntry, z.array(outdatedEntry)]));

const auditSchema = z.object({
  vulnerabilities: z.record(
    z.string(),
    z.object({
      name: z.string(),
      severity: z.string().optional().catch(undefined),
      isDirect: z.boolean().optional().catch(undefined),
      via: z
        .array(
          z.union([
            z.string(),
            z.object({
              title: z.string().optional().catch(undefined),
              url: z.string().optional().catch(undefined),
            }),
          ]),
        )
        .catch([]),
    }),
  ),
});

function npmError(json: unknown): DependencyReport | null {
  const parsed = errorSchema.safeParse(json);
  if (!parsed.success) return null;
  const { code, summary, detail } = parsed.data.error;
  return {
    ok: false,
    message: summary ?? "npm couldn't check the packages.",
    detail: [code, detail].filter(Boolean).join("\n") || null,
  };
}

function outdatedOf(json: unknown): OutdatedPackage[] | null {
  const parsed = outdatedSchema.safeParse(json);
  if (!parsed.success) return null;
  const packages: OutdatedPackage[] = [];
  for (const [name, value] of Object.entries(parsed.data)) {
    const entry = Array.isArray(value) ? value[0] : value;
    const used = entry?.current ?? entry?.wanted ?? null;
    if (!entry?.latest || entry.latest === used) continue;
    packages.push({
      name,
      current: entry.current ?? null,
      wanted: entry.wanted ?? null,
      latest: entry.latest,
      dev: entry.type === undefined ? null : entry.type === "devDependencies",
      major: isMajorUpdate(used, entry.latest),
    });
  }
  return packages;
}

function vulnerableOf(json: unknown): VulnerablePackage[] | null {
  const parsed = auditSchema.safeParse(json);
  if (!parsed.success) return null;
  return Object.values(parsed.data.vulnerabilities).map((entry) => ({
    name: entry.name,
    version: null,
    severity: severityOf(entry.severity),
    direct: entry.isDirect ?? null,
    advisories: entry.via.flatMap((via) =>
      typeof via === "string" ? [] : [{ title: via.title ?? "Advisory", url: via.url ?? null }],
    ),
  }));
}

function readNpm(outdated: ToolOutput, audit: ToolOutput): DependencyReport {
  // `npm outdated` writes nothing when nothing is outdated, and exits with 1 when something is.
  const outdatedJson = outdated.stdout.trim() === "" ? {} : parseJson(outdated.stdout);
  const auditJson = parseJson(audit.stdout);
  const failure = npmError(outdatedJson) ?? npmError(auditJson);
  if (failure) return failure;
  const outdatedPackages = outdatedOf(outdatedJson);
  if (outdatedPackages === null) return toolFailed("npm outdated didn't answer.", outdated);
  const vulnerable = vulnerableOf(auditJson);
  if (vulnerable === null) return toolFailed("npm audit didn't answer.", audit);
  return { ok: true, outdated: outdatedPackages, vulnerable };
}

export const NPM_CHECK: DependencyCheck = {
  tool: "npm",
  program: "npm",
  commands: ["npm outdated --json --long", "npm audit --json"],
  registry: "npm's registry, usually registry.npmjs.org",
  read: readNpm,
};

const MANAGER_NAMES: Record<string, string> = { pnpm: "pnpm", yarn: "Yarn", bun: "Bun" };

export function npmCheck(stack: StackInfo): DependencyCheck | { unsupported: string } {
  if (stack.packageManager === "npm" || stack.packageManager === null) return NPM_CHECK;
  const name = MANAGER_NAMES[stack.packageManager] ?? stack.packageManager;
  return { unsupported: `${name} projects can't be checked yet. npm projects can.` };
}

/** npm's own `build` and `test` scripts (SPEC-phase-7.md §10). */
export function npmRunCommands(stack: StackInfo): RunSupport {
  if (stack.packageManager !== "npm" && stack.packageManager !== null) {
    const name = MANAGER_NAMES[stack.packageManager] ?? stack.packageManager;
    return { unsupported: `${name} projects can't run builds yet. npm projects can.` };
  }
  const kinds = (["build", "test"] as const).filter((kind) => kind in stack.scripts);
  return kinds.length === 0
    ? { unsupported: "It has no build or test script." }
    : { tool: "npm", kinds };
}
