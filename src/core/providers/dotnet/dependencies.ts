import { z } from "zod";
import type { StackInfo } from "../../types";
import { isMajorUpdate, parseJson, severityOf, toolFailed } from "../packageReports";
import type {
  DependencyCheck,
  DependencyReport,
  OutdatedPackage,
  RuntimeUse,
  ToolOutput,
  VulnerablePackage,
} from "../types";

/** .NET versions and NuGet checks (SPEC-phase-7.md §9). */

/** When support ends for .NET 5 and later, as of 2026-12. */
const DOTNET_ENDS: Record<number, string> = {
  5: "2022-05-10",
  6: "2024-11-12",
  7: "2024-05-14",
  8: "2026-11-10",
  9: "2026-11-10",
  10: "2028-11-14",
  11: "2028-11-14",
};

const CORE_ENDS: Record<string, string> = {
  "1.0": "2019-06-27",
  "1.1": "2019-06-27",
  "2.0": "2018-10-01",
  "2.1": "2021-08-21",
  "2.2": "2019-12-23",
  "3.0": "2020-03-03",
  "3.1": "2022-12-13",
};

/** Only versions whose support has ended. Later ones are supported as long as Windows is. */
const FRAMEWORK_ENDS: Record<string, string> = {
  "4.0": "2016-01-12",
  "4.5": "2016-01-12",
  "4.5.1": "2016-01-12",
  "4.5.2": "2022-04-26",
  "4.6": "2022-04-26",
  "4.6.1": "2022-04-26",
};

/** One target framework moniker, such as "net8.0", "net8.0-windows", "netcoreapp3.1" or "net48". */
export function dotnetRuntime(moniker: string): RuntimeUse | null {
  const tfm = moniker.trim().toLowerCase();
  const modern = /^net(\d+)\.\d+/.exec(tfm)?.[1];
  if (modern !== undefined && Number(modern) >= 5) {
    return { label: `.NET ${modern}`, supportEnds: DOTNET_ENDS[Number(modern)] ?? null };
  }
  const core = /^netcoreapp(\d+\.\d+)$/.exec(tfm)?.[1];
  if (core !== undefined) {
    return { label: `.NET Core ${core}`, supportEnds: CORE_ENDS[core] ?? null };
  }
  const framework = /^net(\d)(\d)(\d)?$/.exec(tfm);
  if (framework) {
    const version = framework.slice(1).filter(Boolean).join(".");
    const ends = FRAMEWORK_ENDS[version];
    return ends === undefined ? null : { label: `.NET Framework ${version}`, supportEnds: ends };
  }
  return null;
}

export function dotnetRuntimes(stack: StackInfo): RuntimeUse[] {
  const seen = new Set<string>();
  return (stack.targetFramework ?? "")
    .split(";")
    .map(dotnetRuntime)
    .filter((runtime) => runtime !== null)
    .filter((runtime) => !seen.has(runtime.label) && seen.add(runtime.label));
}

const packageSchema = z.object({
  id: z.string(),
  requestedVersion: z.string().optional().catch(undefined),
  resolvedVersion: z.string().optional().catch(undefined),
  latestVersion: z.string().optional().catch(undefined),
  vulnerabilities: z
    .array(
      z.object({
        severity: z.string().optional().catch(undefined),
        advisoryurl: z.string().optional().catch(undefined),
      }),
    )
    .optional()
    .catch(undefined),
});

type Package = z.infer<typeof packageSchema>;

const listSchema = z.object({
  problems: z
    .array(z.object({ level: z.string().optional(), text: z.string().optional() }))
    .optional()
    .catch(undefined),
  projects: z
    .array(
      z.object({
        frameworks: z
          .array(
            z.object({
              topLevelPackages: z.array(packageSchema).optional().catch(undefined),
              transitivePackages: z.array(packageSchema).optional().catch(undefined),
            }),
          )
          .optional()
          .catch(undefined),
      }),
    )
    .catch([]),
});

type List = z.infer<typeof listSchema>;

function problemsOf(list: List): DependencyReport | null {
  const errors = (list.problems ?? []).filter((problem) => problem.level !== "warning");
  const texts = errors.map((problem) => problem.text ?? "").filter(Boolean);
  if (errors.length === 0) return null;
  return {
    ok: false,
    message: texts[0] ?? ".NET couldn't list the packages.",
    detail: texts.length > 1 ? texts.slice(1).join("\n") : null,
  };
}

/** Every package once, with whether the project names it itself. */
function packagesOf(list: List): { pkg: Package; direct: boolean }[] {
  const seen = new Map<string, { pkg: Package; direct: boolean }>();
  for (const project of list.projects) {
    for (const framework of project.frameworks ?? []) {
      for (const [packages, direct] of [
        [framework.topLevelPackages ?? [], true],
        [framework.transitivePackages ?? [], false],
      ] as const) {
        for (const pkg of packages) {
          const key = `${pkg.id.toLowerCase()}@${pkg.resolvedVersion ?? ""}`;
          const known = seen.get(key);
          if (!known || (direct && !known.direct)) seen.set(key, { pkg, direct });
        }
      }
    }
  }
  return [...seen.values()];
}

/** A version, not a message such as "Not found at the sources". */
const isVersion = (text: string | undefined): text is string => /^\d/.test(text ?? "");

function read(outdated: ToolOutput, vulnerable: ToolOutput): DependencyReport {
  const parsed: List[] = [];
  for (const [output, what] of [
    [outdated, "outdated"],
    [vulnerable, "vulnerable"],
  ] as const) {
    const list = listSchema.safeParse(parseJson(output.stdout));
    if (!list.success) {
      return toolFailed(`.NET couldn't list the ${what} packages.`, output);
    }
    const problem = problemsOf(list.data);
    if (problem) return problem;
    parsed.push(list.data);
  }
  const [outdatedList, vulnerableList] = parsed;
  if (!outdatedList || !vulnerableList) return toolFailed(".NET didn't answer.", outdated);

  const outdatedPackages: OutdatedPackage[] = packagesOf(outdatedList)
    .filter(({ pkg }) => isVersion(pkg.latestVersion) && pkg.latestVersion !== pkg.resolvedVersion)
    .map(({ pkg }) => {
      const latest = pkg.latestVersion ?? "";
      return {
        name: pkg.id,
        current: pkg.resolvedVersion ?? null,
        wanted: pkg.requestedVersion ?? null,
        latest,
        dev: null,
        major: isMajorUpdate(pkg.resolvedVersion ?? null, latest),
      };
    });
  const vulnerablePackages: VulnerablePackage[] = packagesOf(vulnerableList)
    .filter(({ pkg }) => (pkg.vulnerabilities ?? []).length > 0)
    .map(({ pkg, direct }) => {
      const found = pkg.vulnerabilities ?? [];
      const worst = found.map((v) => severityOf(v.severity));
      return {
        name: pkg.id,
        version: pkg.resolvedVersion ?? null,
        severity: worstOf(worst),
        direct,
        advisories: found.map((v) => ({
          // Such as "GHSA-5crp-9r3c-p9vr".
          title: v.advisoryurl?.split("/").pop() || "Advisory",
          url: v.advisoryurl ?? null,
        })),
      };
    });
  return { ok: true, outdated: outdatedPackages, vulnerable: vulnerablePackages };
}

const ORDER = ["unknown", "low", "moderate", "high", "critical"] as const;

function worstOf(severities: VulnerablePackage["severity"][]): VulnerablePackage["severity"] {
  return severities.reduce<VulnerablePackage["severity"]>(
    (worst, next) => (ORDER.indexOf(next) > ORDER.indexOf(worst) ? next : worst),
    "unknown",
  );
}

export const DOTNET_CHECK: DependencyCheck = {
  tool: "dotnet",
  program: "the .NET SDK",
  commands: [
    "dotnet list package --outdated --format json --no-restore",
    "dotnet list package --vulnerable --include-transitive --format json --no-restore",
  ],
  registry: "NuGet, usually nuget.org",
  read,
};

export function dotnetCheck(): DependencyCheck {
  return DOTNET_CHECK;
}
