/** The tools that create projects, for the browser build. */

/** Set in localStorage: "all" (found), "long" (paths) or "fails". */
const TOOLS_KEY = "devlab.mock.tools";

export function mockTools() {
  const mode = localStorage.getItem(TOOLS_KEY);
  if (mode === "fails") {
    // Rejects with the same plain { code, message } shape Rust sends.
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw { code: "IO", message: "The mock tools can't be read." };
  }
  const all = mode === "all";
  const folder = mode === "long" ? `/mock/${"long-folder/".repeat(30)}` : "/mock/tools/";
  const tool = (id: string, label: string, purpose: string, version: string | null) => ({
    id,
    label,
    purpose,
    status: "found",
    path: `${folder}${id}`,
    version,
    problem: null,
  });
  const dotnet = tool("dotnet", ".NET SDK", ".NET projects", "10.0.100");
  const cargo = tool("cargo", "Rust (Cargo)", "Building Tauri projects", null);
  return [
    tool("node", "Node.js", "JavaScript, TypeScript and Tauri projects", "26.7.0"),
    tool("npm", "npm", "Downloading the tools that create those projects", "11.5.0"),
    all
      ? dotnet
      : {
          ...dotnet,
          status: "problem",
          version: null,
          problem: "Its version couldn't be read. It may only have a runtime, not an SDK.",
        },
    all ? cargo : { ...cargo, status: "notFound", path: null },
    { ...tool("git", "Git", "The new project's repository", "2.56.1"), path: null },
  ];
}
