/**
 * The AI context files of the mock projects "web-app" and "api", for the Library page in the
 * browser build. Their texts are with the other mock files, but not in the file tree. None is
 * in a folder of the tree, because that would change what deleting the folder counts.
 */

/** Set in localStorage: "web-app" has this many more files. */
const MANY_KEY = "devlab.mock.contextMany";
/** Set in localStorage: "api" can't be read, and "web-app" reaches a limit. */
const PROBLEMS_KEY = "devlab.mock.contextProblems";
/** Set in localStorage: there are no files. */
const NONE_KEY = "devlab.mock.contextNone";

const HOUR = 3_600_000;

/** Path, and the pattern that it fits. */
const FILES: Readonly<Record<string, readonly [path: string, glob: string][]>> = {
  "web-app": [
    ["CLAUDE.md", "**/CLAUDE.md"],
    [".mcp.json", ".mcp.json"],
    [".claude/agents/review.md", ".claude/agents/**"],
    ["DESIGN-SYSTEM.md", "**/design-system.md"],
  ],
  api: [["AGENTS.md", "**/AGENTS.md"]],
};

export const MOCK_CONTEXT_TEXTS: Readonly<Record<string, string>> = {
  "CLAUDE.md": "# Rules for the web app\n\nSee [the guide](docs/guide.md).\n",
  "AGENTS.md": "# Rules for the API\n",
  ".mcp.json": '{ "mcpServers": { "demo": { "env": { "KEY": "mock-key-123" } } } }\n',
  ".claude/agents/review.md": "# Review agent\n\n<script>window.pwned = true</script>\n",
  "DESIGN-SYSTEM.md": "# Design system\n",
};

export function findMockContext(project: string, patterns: unknown) {
  const name = project.slice(project.lastIndexOf("/") + 1);
  if (localStorage.getItem(NONE_KEY) !== null) return { files: [], incomplete: false };
  const problems = localStorage.getItem(PROBLEMS_KEY) !== null;
  if (problems && name === "api") {
    // Rejects with the same plain { code, message } shape Rust sends.
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw { code: "IO", message: "Couldn't read the project folder." };
  }
  const globs: unknown[] = Array.isArray(patterns)
    ? patterns.map((item: unknown) =>
        typeof item === "object" && item !== null && "glob" in item ? item.glob : null,
      )
    : [];
  const many = name === "web-app" ? Number(localStorage.getItem(MANY_KEY) ?? 0) : 0;
  const more = Array.from({ length: many }, (_, index): readonly [string, string] => [
    `docs/specs/spec-${String(index + 1)}.md`,
    "docs/specs/**",
  ]);
  return {
    files: [...(FILES[name] ?? []), ...more].map(([path, glob], index) => ({
      path,
      pattern: globs.indexOf(glob),
      sizeBytes: MOCK_CONTEXT_TEXTS[path]?.length ?? 100,
      modifiedMs: Date.now() - index * HOUR,
    })),
    incomplete: problems && name === "web-app",
  };
}
