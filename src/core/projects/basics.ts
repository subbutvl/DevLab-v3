/**
 * Basic files for new projects (SPEC-phase-4.md §5). Rust has the same rules in
 * src-tauri/src/scaffold/basics.rs and decides; this only shows problems earlier.
 */

export const BASIC_FILES = ["readme", "gitignore", "editorconfig", "license"] as const;
export type BasicFile = (typeof BASIC_FILES)[number];

export const LICENSES = [
  { id: "none", label: "No license" },
  { id: "mit", label: "MIT" },
  { id: "apache", label: "Apache 2.0" },
] as const;
export type LicenseId = (typeof LICENSES)[number]["id"];

export const DESCRIPTION_MAX = 500;
export const HOLDER_MAX = 100;

/** What the user typed and chose. It's kept when another template is chosen. */
export interface BasicFields {
  readme: boolean;
  description: string;
  gitignore: boolean;
  editorconfig: boolean;
  license: LicenseId;
  /** The copyright holder, only in the MIT license. */
  holder: string;
}

export const DEFAULT_BASICS: BasicFields = {
  readme: true,
  description: "",
  gitignore: true,
  editorconfig: true,
  license: "none",
  holder: "",
};

/** What Rust gets. */
export interface Basics {
  /** The description in the README, or null without a README. */
  readme: string | null;
  gitignore: boolean;
  editorconfig: boolean;
  license: { kind: "mit"; holder: string; year: number } | { kind: "apache" } | null;
}

/** Only what the template has. */
export function basicsFor(
  fields: BasicFields,
  available: readonly BasicFile[],
  year: number,
): Basics {
  const has = (file: BasicFile) => available.includes(file);
  const license = has("license") ? fields.license : "none";
  return {
    readme: has("readme") && fields.readme ? fields.description.trim() : null,
    gitignore: has("gitignore") && fields.gitignore,
    editorconfig: has("editorconfig") && fields.editorconfig,
    license:
      license === "mit"
        ? { kind: "mit", holder: fields.holder.trim(), year }
        : license === "apache"
          ? { kind: "apache" }
          : null,
  };
}

/** The names of the chosen files, as Rust writes them. */
export function chosenFiles({ readme, gitignore, editorconfig, license }: Basics): string[] {
  return [
    ...(readme === null ? [] : ["README.md"]),
    ...(gitignore ? [".gitignore"] : []),
    ...(editorconfig ? [".editorconfig"] : []),
    ...(license === null ? [] : ["LICENSE"]),
  ];
}

/** Returns an error message, or null. Text that isn't used doesn't count. */
export function basicsProblem({ readme, license }: Basics): string | null {
  if (readme !== null && Array.from(readme).length > DESCRIPTION_MAX) {
    return `Use at most ${String(DESCRIPTION_MAX)} characters for the description.`;
  }
  if (license?.kind === "mit") {
    if (license.holder === "") return "Enter the name for the license.";
    if (Array.from(license.holder).length > HOLDER_MAX) {
      return `Use at most ${String(HOLDER_MAX)} characters for the name in the license.`;
    }
  }
  return null;
}
