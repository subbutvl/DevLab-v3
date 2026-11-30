/** Which files are AI context, and of which type (SPEC-phase-3.md §2). */

export const ITEM_TYPES = [
  "rules",
  "spec-template",
  "design-system",
  "prompt",
  "agent",
  "mcp-config",
  "other",
] as const;
export type ItemType = (typeof ITEM_TYPES)[number];

export interface ContextPattern {
  /** Relative to the project. `*` is part of a name, and `**` any number of folders. */
  glob: string;
  /** Folders above the file, at most. */
  maxDepth: number;
  type: ItemType;
}

/** As deep as Rust goes (src-tauri/src/context.rs). */
const DEEP = 8;
/** For names that are looked for in every folder. */
const EVERYWHERE = 3;

const pattern = (type: ItemType, glob: string, maxDepth = DEEP): ContextPattern => ({
  glob,
  maxDepth,
  type,
});

/** The first one that fits a file decides its type. Names ignore case. */
export const CONTEXT_PATTERNS: readonly ContextPattern[] = [
  pattern("rules", "**/CLAUDE.md", EVERYWHERE),
  pattern("rules", "**/AGENTS.md", EVERYWHERE),
  pattern("rules", "**/GEMINI.md", EVERYWHERE),
  pattern("rules", ".claude/CLAUDE.md"),
  pattern("rules", ".cursorrules"),
  pattern("rules", ".windsurfrules"),
  pattern("rules", ".cursor/rules/**/*.mdc"),
  pattern("rules", ".github/copilot-instructions.md"),
  pattern("rules", ".github/instructions/**/*.md"),
  pattern("agent", ".claude/agents/**"),
  pattern("prompt", ".claude/commands/**"),
  pattern("prompt", ".claude/skills/**"),
  pattern("mcp-config", ".mcp.json"),
  pattern("design-system", "**/design-system.md", EVERYWHERE),
  pattern("spec-template", "docs/specs/**"),
  pattern("spec-template", "PRD.md"),
  pattern("spec-template", "SPEC*.md"),
];

/** These often contain keys, so they are only read when the user asks for it. */
export function mayContainKeys(type: ItemType): boolean {
  return type === "mcp-config";
}
