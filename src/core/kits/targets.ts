import { validateFileName } from "../files/names";
import { basename } from "../paths";

/**
 * Where a kit may write (ADR-0010). The same rules as `check_target` in
 * src-tauri/src/apply.rs, which decides; this only shows problems earlier.
 */

const MAX_PATH_CHARS = 300;
const MAX_PARTS = 10;
const MCP_FILES: readonly string[] = [".mcp.json", ".cursor/mcp.json", ".vscode/mcp.json"];
const SPECS = "docs/specs/";

/** Other programs can start what is in these files. */
export function isMcpTarget(path: string): boolean {
  return MCP_FILES.includes(path.toLowerCase());
}

/** Returns an error message, or null if a kit may write to this path in a project. */
export function targetProblem(path: string): string | null {
  if (path === "") return "Enter a path.";
  if (Array.from(path).length > MAX_PATH_CHARS || path.split("/").length > MAX_PARTS) {
    return "This path is too long.";
  }
  if (path.includes("{{") || path.includes("}}")) return "Paths can't contain placeholders.";
  for (const part of path.split("/")) {
    const problem = validateFileName(part);
    if (problem !== null) {
      return part === "" || part === "." || part === ".."
        ? "Use a path in the project, such as docs/AGENTS.md."
        : problem;
    }
  }
  const lower = path.toLowerCase();
  if (lower.split("/")[0] === ".devlab") return "DevLab uses the .devlab folder itself.";

  const name = basename(lower);
  if (/\.(md|markdown|mdc)$/.test(name) || /^\.(cursorrules|windsurfrules)$/.test(name)) {
    return null;
  }
  const settings = /\.(json|yaml|yml|toml|txt)$/.test(name);
  if (settings && (lower.startsWith(SPECS) || isMcpTarget(path))) return null;
  return "Kits can only write Markdown, AI rules and MCP settings, and other text or settings files in docs/specs.";
}
