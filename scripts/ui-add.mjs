// Wraps `shadcn add` and repairs its output for this repo.
// The CLI resolves our `@/lib/utils` alias to a bare `cn` package import and
// installs an unrelated npm package named `cn`. This script fixes both.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const components = process.argv.slice(2);
if (components.length === 0) {
  console.error("Usage: pnpm ui:add <component> [...components]");
  process.exit(1);
}

// Re-use the pnpm that launched this script, run through node: no shell involved.
const pnpmEntry = process.env["npm_execpath"];
if (!pnpmEntry) {
  console.error("Run this through pnpm: pnpm ui:add <component>");
  process.exit(1);
}
const run = (args) =>
  execFileSync(process.execPath, [pnpmEntry, ...args], {
    // Answer "no" to every "overwrite existing file?" prompt: our ui files are customized.
    input: "n\n".repeat(20),
    stdio: ["pipe", "inherit", "inherit"],
  });

run(["dlx", "shadcn@latest", "add", ...components, "-y", "--cwd", process.cwd()]);

const uiDir = join("src", "components", "ui");
for (const file of readdirSync(uiDir)) {
  const path = join(uiDir, file);
  const source = readFileSync(path, "utf8");
  const fixed = source.replaceAll('from "cn"', 'from "@/lib/utils"');
  if (fixed !== source) writeFileSync(path, fixed);
}

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
if (pkg.dependencies?.cn) run(["remove", "cn"]);
