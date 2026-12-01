import { normalizeRel, relDirname, relJoin } from "../../paths";
import type { Dependency } from "../../types";

/** The parts of a csproj/fsproj that DevLab reads. Parsed with regexes: no DOM in core. */
export interface MsBuildProject {
  sdk: string | null;
  targetFramework: string | null;
  outputType: string | null;
  assemblyName: string | null;
  useMaui: boolean;
  useWpf: boolean;
  useWindowsForms: boolean;
  packages: Dependency[];
}

function decode(value: string): string {
  return value
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&")
    .trim();
}

function stripComments(xml: string): string {
  return xml.replace(/<!--[\s\S]*?-->/g, "");
}

/** Text of the first `<name>…</name>` element (case-insensitive), or null. */
function element(xml: string, name: string): string | null {
  const match = new RegExp(`<${name}(?:\\s[^>]*)?>([^<]*)</${name}>`, "i").exec(xml);
  return match?.[1] === undefined ? null : decode(match[1]) || null;
}

function attribute(tag: string, name: string): string | null {
  const match = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(tag);
  const value = match?.[1] ?? match?.[2];
  return value === undefined ? null : decode(value);
}

/** Null if it's a formula: only MSBuild can work that out. */
function plainName(xml: string): string | null {
  const name = element(xml, "AssemblyName");
  return name !== null && /[$@%]\(/.test(name) ? null : name;
}

function isTrue(value: string | null): boolean {
  return value?.toLowerCase() === "true";
}

export function parseMsBuildProject(text: string): MsBuildProject {
  const xml = stripComments(text);
  const projectTag = /<Project\b[^>]*>/i.exec(xml)?.[0] ?? "";
  const sdkElement = /<Sdk\b[^>]*>/i.exec(xml)?.[0];

  const packages: Dependency[] = [];
  for (const match of xml.matchAll(
    /<PackageReference\b([^>]*?)(?:\/>|>([\s\S]*?)<\/PackageReference>)/gi,
  )) {
    const attributes = match[1] ?? "";
    const name = attribute(attributes, "Include") ?? attribute(attributes, "Update");
    if (!name) continue;
    const version = attribute(attributes, "Version") ?? element(match[2] ?? "", "Version") ?? "";
    packages.push({ name, version, dev: false });
  }
  packages.sort((a, b) => a.name.localeCompare(b.name));

  return {
    sdk: attribute(projectTag, "Sdk") ?? (sdkElement ? attribute(sdkElement, "Name") : null),
    targetFramework: element(xml, "TargetFramework") ?? element(xml, "TargetFrameworks"),
    outputType: element(xml, "OutputType"),
    assemblyName: plainName(xml),
    useMaui: isTrue(element(xml, "UseMaui")),
    useWpf: isTrue(element(xml, "UseWPF")),
    useWindowsForms: isTrue(element(xml, "UseWindowsForms")),
    packages,
  };
}

/** Framework label (SPEC-phase-1.md §7). */
export function dotnetFramework(project: MsBuildProject): string {
  const sdk = project.sdk?.toLowerCase() ?? "";
  const hasPackage = (name: string) =>
    project.packages.some((pkg) => pkg.name.toLowerCase() === name.toLowerCase());

  if (
    sdk === "microsoft.net.sdk.blazorwebassembly" ||
    hasPackage("Microsoft.AspNetCore.Components.WebAssembly")
  ) {
    return "Blazor";
  }
  if (sdk === "microsoft.net.sdk.web") return "ASP.NET Core";
  if (project.useMaui) return ".NET MAUI";
  if (project.useWpf) return "WPF";
  if (project.useWindowsForms) return "WinForms";
  if (project.outputType?.toLowerCase() === "exe") return "Console";
  return "Class Library";
}

/** Apps before consoles before libraries, so the primary framework is the app's. */
export function frameworkRank(framework: string): number {
  if (framework === "Class Library") return 2;
  if (framework === "Console") return 1;
  return 0;
}

const PROJECT_FILE = /\.(cs|fs)proj$/i;

/**
 * Project files referenced by a `.sln` or `.slnx` at `slnPath` (relative to the project).
 * Returns project-relative paths; references that climb out of the project are dropped.
 */
export function solutionProjects(slnPath: string, text: string): string[] {
  const references: string[] = [];
  if (slnPath.toLowerCase().endsWith(".slnx")) {
    for (const match of text.matchAll(/<Project\b[^>]*\bPath\s*=\s*"([^"]+)"/gi)) {
      if (match[1]) references.push(match[1]);
    }
  } else {
    // Project("{type-guid}") = "Name", "src\Api\Api.csproj", "{guid}"
    for (const match of text.matchAll(/^Project\("[^"]*"\)\s*=\s*"[^"]*",\s*"([^"]+)"/gm)) {
      if (match[1]) references.push(match[1]);
    }
  }

  const base = relDirname(slnPath);
  return references
    .filter((reference) => PROJECT_FILE.test(reference))
    .map((reference) => normalizeRel(relJoin(base, reference.replaceAll("\\", "/"))))
    .filter((path): path is string => path !== null && path !== "");
}

export function isProjectFile(relPath: string): boolean {
  return PROJECT_FILE.test(relPath);
}
