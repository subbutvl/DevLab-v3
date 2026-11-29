import type { Dependency } from "../../types";

/**
 * A minimal Cargo.toml reader: `[package]` name/version/description and
 * `[dependencies]` / `[dev-dependencies]` entries. Enough for display; not a TOML parser.
 */
export interface CargoManifest {
  name: string | null;
  version: string | null;
  description: string | null;
  dependencies: Dependency[];
}

function unquote(value: string): string | null {
  const match = /^\s*"([^"]*)"|^\s*'([^']*)'/.exec(value);
  return match ? (match[1] ?? match[2] ?? null) : null;
}

/** `"2.1"` or `{ version = "2.1", features = [...] }` → "2.1". Path/git deps → "". */
function dependencyVersion(value: string): string {
  const direct = unquote(value);
  if (direct !== null) return direct;
  const inline = /\bversion\s*=\s*"([^"]*)"/.exec(value);
  return inline?.[1] ?? "";
}

export function parseCargoToml(text: string): CargoManifest {
  const manifest: CargoManifest = {
    name: null,
    version: null,
    description: null,
    dependencies: [],
  };
  let section = "";

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/\s+#.*$/, "").trim();
    if (line === "" || line.startsWith("#")) continue;

    const header = /^\[\s*([^\]]+?)\s*\]$/.exec(line);
    if (header?.[1] !== undefined) {
      section = header[1];
      continue;
    }

    const entry = /^([A-Za-z0-9_.-]+)\s*=\s*(.+)$/.exec(line);
    if (!entry?.[1] || entry[2] === undefined) continue;
    const [key, value] = [entry[1], entry[2]];

    if (section === "package") {
      if (key === "name") manifest.name = unquote(value);
      else if (key === "version") manifest.version = unquote(value);
      else if (key === "description") manifest.description = unquote(value);
    } else if (section === "dependencies" || section === "dev-dependencies") {
      manifest.dependencies.push({
        name: key,
        version: dependencyVersion(value),
        dev: section === "dev-dependencies",
      });
    }
  }

  manifest.dependencies.sort((a, b) => a.name.localeCompare(b.name));
  return manifest;
}
