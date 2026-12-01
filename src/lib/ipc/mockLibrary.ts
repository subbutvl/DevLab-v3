/**
 * The AI context library for the browser build, in memory. "Create" makes an empty one.
 * "Open" uses one that has two items, and one whose details aren't valid.
 */

/** Set in localStorage: the user cancels the native dialogs. */
const CANCEL_KEY = "devlab.mock.libraryCancel";
/** Set in localStorage: the library can't be used, with this message. */
const PROBLEM_KEY = "devlab.mock.libraryProblem";
/** Set in localStorage to `{ "path": …, "text": … }`: another program changes a file once. */
const EXTERNAL_KEY = "devlab.mock.libraryExternal";
/** Set in localStorage: deleting fails. */
const NO_TRASH_KEY = "devlab.mock.libraryNoTrash";
/** Set in localStorage: saving `item.json` fails once. */
const DETAILS_FAIL_KEY = "devlab.mock.libraryDetailsFail";

/** Set in localStorage: the user cancels the question about the remote. */
const NO_REMOTE_KEY = "devlab.mock.libraryNoRemote";
/** Set in localStorage: why the remote can't be set. */
const REMOTE_PROBLEM_KEY = "devlab.mock.libraryRemoteProblem";

/** Set in localStorage: "Open" also has a design system, and specs, one of which clashes. */
const TEMPLATES_KEY = "devlab.mock.libraryTemplates";

const PATH = "/mock/Documents/my-library";

function fail(code: string, message: string): never {
  // Rejects with the same plain { code, message } shape Rust sends.
  // eslint-disable-next-line @typescript-eslint/only-throw-error
  throw { code, message };
}

const details = (id: string, name: string, description: string, tags: string[]) =>
  `${JSON.stringify(
    {
      id,
      type: id.split("/")[0],
      name,
      description,
      tags,
      targets: [],
      placeholders: [],
      future: "kept",
    },
    null,
    2,
  )}\n`;

const EXISTING: readonly (readonly [string, string])[] = [
  [
    "items/rules/web-rules/item.json",
    details("rules/web-rules", "Web rules", "For web apps", ["react", "web"]),
  ],
  ["items/rules/web-rules/CLAUDE.md", "# Web rules\n\nSee [the guide](docs/guide.md).\n"],
  ["items/rules/web-rules/more/extra.mdc", "More rules for {{project.name}} and {{team}}\n"],
  ["items/rules/web-rules/run.sh", "echo no\n"],
  ["items/mcp-config/tools/item.json", details("mcp-config/tools", "Tools", "MCP servers", [])],
  ["items/mcp-config/tools/mcp.json", '{ "KEY": "library-key-456" }\n'],
  ["items/prompt/broken/item.json", "not json"],
  ["items/prompt/broken/prompt.md", "# Broken\n"],
];

const TEMPLATES: readonly (readonly [string, string])[] = [
  [
    "items/design-system/acme/item.json",
    details("design-system/acme", "Acme design", "Colors and type", []),
  ],
  ["items/design-system/acme/README.md", "# Acme design for {{project.name}}\n"],
  [
    "items/spec-template/feature/item.json",
    details("spec-template/feature", "Feature spec", "", []),
  ],
  ["items/spec-template/feature/feature.md", "# Feature\n"],
  [
    "items/spec-template/rules/item.json",
    details("spec-template/rules", "Rules spec", "", []).replace(
      '"targets": []',
      '"targets": ["docs/RULES.md"]',
    ),
  ],
  ["items/spec-template/rules/rules.md", "# Rules\n"],
];

const kitJson = (id: string, name: string, items: [string, string, string][]) =>
  `${JSON.stringify(
    {
      id,
      name,
      description: "",
      items: items.map(([itemId, file, targetPath]) => ({ itemId, file, targetPath })),
      future: "kept",
    },
    null,
    2,
  )}\n`;

/** The kits of the library that "Open" uses, by slug. */
const EXISTING_KITS: readonly (readonly [string, string])[] = [
  [
    "web-kit",
    kitJson("web-kit", "Web kit", [
      ["rules/web-rules", "CLAUDE.md", "CLAUDE.md"],
      ["rules/web-rules", "more/extra.mdc", ".cursor/rules/extra.mdc"],
      ["mcp-config/tools", "mcp.json", ".mcp.json"],
      ["rules/web-rules", "run.sh", "run.sh"],
    ]),
  ],
  [
    "small-kit",
    kitJson("small-kit", "Small kit", [["rules/web-rules", "CLAUDE.md", "docs/RULES.md"]]),
  ],
  ["broken-kit", "not json"],
];

const versionOf = (text: string) => `${String(text.length)}:${text}`;

export function createMockLibrary() {
  let chosen = false;
  let remote: string | null = null;
  let files = new Map<string, string>();
  let kits = new Map<string, string>();

  const ready = () => {
    if (!chosen) fail("NOT_FOUND", "Set up the library first.");
  };
  const read = (path: string) => {
    ready();
    const change = localStorage.getItem(EXTERNAL_KEY);
    if (change !== null) {
      localStorage.removeItem(EXTERNAL_KEY);
      const parsed: unknown = JSON.parse(change);
      if (typeof parsed === "object" && parsed !== null && "path" in parsed && "text" in parsed) {
        files.set(String(parsed.path), String(parsed.text));
      }
    }
    return files.get(path) ?? fail("NOT_FOUND", "Couldn't open this file.");
  };
  const pick = (next: Map<string, string>, nextKits: Map<string, string>) => {
    if (localStorage.getItem(CANCEL_KEY) !== null) return false;
    chosen = true;
    files = next;
    kits = nextKits;
    remote = null;
    return true;
  };

  return {
    state() {
      const message = localStorage.getItem(PROBLEM_KEY);
      const problem = message === null ? null : { code: "NOT_FOUND", message };
      return chosen ? { path: PATH, name: "my-library", description: "", problem } : null;
    },

    create: () => pick(new Map(), new Map()),
    choose: () => {
      const more = localStorage.getItem(TEMPLATES_KEY) !== null ? TEMPLATES : [];
      return pick(new Map([...EXISTING, ...more]), new Map(EXISTING_KITS));
    },

    forget() {
      chosen = false;
      return null;
    },

    kits() {
      ready();
      const list = [...kits].map(([slug, json]) => ({ slug, json, version: versionOf(json) }));
      return { kits: list, incomplete: false };
    },

    saveKit(slug: string, json: string, expected: string | null) {
      ready();
      const current = kits.get(slug);
      if ((current === undefined ? null : versionOf(current)) !== expected) {
        fail("CONFLICT", "There is already a kit with this name.");
      }
      kits.set(slug, json);
      sessionStorage.setItem(`devlab.mock.kit:${slug}`, json);
      return { version: versionOf(json), sizeBytes: json.length, modifiedMs: Date.now() };
    },

    trashKit(slug: string) {
      ready();
      kits.delete(slug);
      return null;
    },

    /** Only CLAUDE.md is exactly as committed. */
    sources: (paths: string[]) =>
      paths.map((path) => (path.endsWith("/CLAUDE.md") ? "a".repeat(40) : null)),

    remote() {
      ready();
      return { url: remote, problem: localStorage.getItem(REMOTE_PROBLEM_KEY) };
    },

    setRemote(url: string, trusted: boolean) {
      ready();
      if (!url.startsWith("https://") || url.includes("@")) {
        fail("INVALID_INPUT", "Leave out the name, password or token.");
      }
      if (!trusted) fail("NOT_TRUSTED", "Trust this repository first.");
      if (localStorage.getItem(NO_REMOTE_KEY) !== null) return false;
      remote = url;
      return true;
    },

    items() {
      ready();
      const folders = new Set(
        [...files.keys()].map((path) => path.split("/").slice(0, 3).join("/")),
      );
      const items = [...folders].map((folder) => {
        const [, type = "", slug = ""] = folder.split("/");
        const json = files.get(`${folder}/item.json`) ?? null;
        return {
          type,
          slug,
          json,
          version: json === null ? null : versionOf(json),
          files: [...files]
            .filter(([path]) => path.startsWith(`${folder}/`) && !path.endsWith("/item.json"))
            .map(([path, text]) => ({
              path: path.slice(folder.length + 1),
              sizeBytes: text.length,
            })),
        };
      });
      return { items, incomplete: false };
    },

    open(path: string) {
      const text = read(path);
      const locked = /\.(md|json)$/.test(path) ? null : "type";
      return {
        content: { kind: "text", text, version: versionOf(text), locked },
        sizeBytes: text.length,
        modifiedMs: Date.UTC(2026, 0, 2),
      };
    },

    save(path: string, text: string, expected: string) {
      if (path.endsWith("/item.json") && localStorage.getItem(DETAILS_FAIL_KEY) !== null) {
        localStorage.removeItem(DETAILS_FAIL_KEY);
        fail("IO", "Couldn't save the file.");
      }
      if (versionOf(read(path)) !== expected) {
        fail("CONFLICT", "This file was changed by another program.");
      }
      files.set(path, text);
      // Tests read what was saved.
      sessionStorage.setItem(`devlab.mock.saved:${path}`, text);
      return { version: versionOf(text), sizeBytes: text.length, modifiedMs: Date.now() };
    },

    add(item: unknown) {
      ready();
      sessionStorage.setItem("devlab.mock.added", JSON.stringify(item));
      if (typeof item !== "object" || item === null) return fail("INVALID_INPUT", "No item.");
      const value = (key: string) => String(Object.entries(item).find(([k]) => k === key)?.[1]);
      const folder = `items/${value("type")}/${value("slug")}`;
      if ([...files.keys()].some((path) => path.startsWith(`${folder}/`))) {
        fail("CONFLICT", "There is already an item of this type with this name.");
      }
      files.set(`${folder}/item.json`, value("json"));
      files.set(`${folder}/${value("fileName")}`, value("text"));
      return null;
    },

    trash(type: string, slug: string) {
      ready();
      if (localStorage.getItem(NO_TRASH_KEY) !== null) {
        fail("IO", "Couldn't move this to the Recycle Bin, so nothing was deleted.");
      }
      const folder = `items/${type}/${slug}/`;
      for (const path of [...files.keys()]) if (path.startsWith(folder)) files.delete(path);
      return null;
    },

    history(path: string) {
      const subjects = path.includes("/web-rules/") ? ["Change the rules", "Add the rules"] : [];
      const commits = subjects.map((subject, index) => ({
        hash: String(index + 1).repeat(40),
        parents: [],
        author: "Mock User",
        timeMs: Date.now() - index * 3_600_000,
        subject,
      }));
      return { commits, more: false };
    },

    diff(hash: string) {
      const text = `@@ -1 +1 @@\n-Before ${hash.slice(0, 1)}\n+After ${hash.slice(0, 1)}\n`;
      return { text: `--- a/CLAUDE.md\n+++ b/CLAUDE.md\n${text}`, truncated: false };
    },
  };
}
