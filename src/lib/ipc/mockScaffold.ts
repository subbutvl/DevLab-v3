import { emit } from "@tauri-apps/api/event";
import { z } from "zod";
import { notesFor } from "@/core/stack/notes";
import { findSet } from "@/core/stack/preview";

/** Creating projects in the browser build. New ones are like the mock project "web-app". */

/** Set in localStorage: "fails" (with something left), "empty" (nothing left) or "taken". */
const MODE_KEY = "devlab.mock.scaffold";
/** Set in localStorage: how long the tool takes, in ms. */
const SLOW_KEY = "devlab.mock.scaffoldSlow";
/** Set in localStorage: moving what is left to the trash fails. */
const NO_TRASH_KEY = "devlab.mock.scaffoldNoTrash";
/** Set in localStorage: the native question before a download was cancelled. */
const NO_DOWNLOAD_KEY = "devlab.mock.scaffoldNoDownload";
/** Set in localStorage: the tool unexpectedly creates a README. */
const KEPT_KEY = "devlab.mock.scaffoldKept";

/** Set in localStorage: "inRepository" or "missing", so there can't be a repository. */
const GIT_KEY = "devlab.mock.scaffoldGit";

const basicsSchema = z.object({
  readme: z.string().nullable(),
  gitignore: z.boolean(),
  editorconfig: z.boolean(),
  license: z.looseObject({ kind: z.enum(["mit", "apache"]) }).nullable(),
});
const ALL_BASICS = ["readme", "gitignore", "editorconfig", "license"];

/** Icons from public/stack-icons/, as the real catalog has for every choice. */
const ICONS: Record<string, string> = {
  "mock-web": "react",
  "mock-css": "tailwind",
  "mock-paint": "bootstrap",
  "mock-check": "eslint",
  "mock-format": "prettier",
  "mock-all": "biome",
};

const category = (id: string, label: string, required: boolean) => {
  return { id, label, multiple: false, required, none: null };
};
const choice = (id: string, label: string, description: string, basics: string[], group = "") => {
  const base = group !== "";
  return {
    id,
    category: base ? "base" : "style",
    group,
    label,
    description,
    icon: ICONS[id] ?? null,
    basics,
    needs: base ? [] : [{ anyOf: ["mock-web"], reason: `${label} needs Mock web.` }],
    conflicts: [],
  };
};
const tool = (id: string, label: string, description: string) => {
  return { ...choice(id, label, description, []), category: "tools" };
};
const set = (
  choices: string[],
  files: string[] | null,
  changes: string[] = [],
  adds: string[] = [],
) => {
  const start = ["mock-tool", "new"];
  const commands = [[...start, "{name}", ...choices]];
  return { choices, files, changes, adds, commands, copies: null };
};
const WEB_FILES = ["README.md", "package.json", "src/app.ts", "src/mock.css"];

const CATALOG = {
  categories: [
    category("base", "Project", true),
    {
      ...category("style", "Style", false),
      none: { label: "No style", description: "Only the template's own style", icon: "css3" },
    },
    {
      ...category("tools", "Tools", false),
      multiple: true,
      none: { label: "No tools", description: "Only the template's own tools", icon: null },
    },
    // Without choices, so it isn't shown.
    {
      ...category("empty", "Empty", false),
      none: { label: "No empty", description: "Hidden", icon: null },
    },
  ],
  choices: [
    choice("mock-api", "Mock API", "An API for tests", ALL_BASICS, "Servers"),
    choice("mock-app", "Mock app", "An app for tests", [], "Apps"),
    choice("mock-web", "Mock web", "Downloads its tool", ["license"], "Apps"),
    choice("mock-phone", "Mock phone", "Copies a template", ["editorconfig"], "Phones"),
    choice("mock-css", "Mock CSS", "Styles for tests", []),
    choice("mock-paint", "Mock paint", "Colors for tests", []),
    tool("mock-check", "Mock check", "Checks code for tests"),
    tool("mock-format", "Mock format", "Formats code for tests"),
    {
      ...tool("mock-all", "Mock all", "Checks and formats for tests"),
      conflicts: [{ with: "mock-format", reason: "Mock all already formats the code." }],
    },
  ],
  presets: [
    { id: "styled", label: "Styled web", choices: ["mock-web", "mock-css"] },
    { id: "server", label: "Server", choices: ["mock-api"] },
    { id: "old", label: "Old preset", choices: ["mock-api", "mock-css"] },
  ],
  notes: [
    {
      choices: ["mock-phone"],
      title: "The mock check finds an error",
      text: "It comes from the mock template.",
      fix: ["Open <b>app.json</b>.", "Remove the last line."],
    },
    {
      choices: ["mock-web", "mock-css"],
      title: "Mock CSS needs the internet",
      text: "It's downloaded when the project is built.",
      fix: [],
    },
  ],
  // "Mock paint" follows the rules, but wasn't tested.
  sets: [
    set(["mock-api"], null),
    set(["mock-app"], ["app.txt"]),
    {
      choices: ["mock-phone"],
      files: ["README.md", "app.json", "package.json"],
      changes: ["app.json", "package.json"],
      adds: [],
      commands: [["mock-tool", "install"]],
      copies: "mock-template@7.8.9",
    },
    set(["mock-web"], WEB_FILES),
    set(["mock-web", "mock-css"], [...WEB_FILES, "mock.config"], ["mock.config", "src/mock.css"]),
    set(
      ["mock-web", "mock-check", "mock-format"],
      [...WEB_FILES, "check.config", ".mockformat"],
      ["package.json"],
      [".mockformat", "check.config"],
    ),
  ],
};

const LEFTOVER = {
  id: "6f1e2d3c-0000-4000-8000-000000000001",
  path: "/mock/data/new-projects/6f1e2d3c-0000-4000-8000-000000000001",
};

function fail(code: string, message: string, detail?: string): never {
  // Rejects with the same plain { code, message } shape Rust sends.
  // eslint-disable-next-line @typescript-eslint/only-throw-error
  throw { code, message, ...(detail === undefined ? {} : { detail }) };
}

export function createMockScaffold(rootPath: (id: string) => string | undefined) {
  let cancel: (() => void) | null = null;

  const read = (value: unknown) => {
    const fields = new Map<string, unknown>(
      typeof value === "object" && value !== null ? Object.entries(value) : [],
    );
    const text = (key: string) => String(fields.get(key));
    const root = rootPath(text("rootId")) ?? fail("NOT_FOUND", "This scan root was removed.");
    const folder = text("folder");
    if (folder === "missing") fail("NOT_FOUND", "This folder doesn't exist.");
    if (localStorage.getItem(MODE_KEY) === "taken") {
      fail("CONFLICT", "There is already a file or folder with this name.");
    }
    const parent = folder === "" ? root : `${root}/${folder}`;
    const choices = z.array(z.string()).parse(fields.get("choices"));
    const tested = findSet(CATALOG.sets, choices);
    if (tested === null) {
      fail("INVALID_INPUT", "This combination wasn't tested, so DevLab doesn't create it.");
    }
    const bases = CATALOG.choices.filter((item) => item.category === "base");
    const template = bases.find(({ id }) => choices.includes(id))?.id ?? "";
    const { changes, adds: creates } = tested;
    const notes = notesFor(CATALOG.notes, choices);
    const style = choices.includes("mock-css") ? "mock-css" : "none";
    const path = `${parent}/${text("name")}`;
    const basics = basicsSchema.parse(fields.get("basics"));
    const adds = [
      ...(basics.readme === null ? [] : ["README.md"]),
      ...(basics.gitignore ? [".gitignore"] : []),
      ...(basics.editorconfig ? [".editorconfig"] : []),
      ...(basics.license === null ? [] : ["LICENSE"]),
    ];
    return { template, style, name: text("name"), path, basics, adds, changes, creates, notes };
  };

  return {
    catalog: () => CATALOG,

    plan(value: unknown) {
      const { template, name, path, adds, changes, creates, notes } = read(value);
      const git = localStorage.getItem(GIT_KEY) ?? "available";
      const tool = "/mock/Program Files/tool";
      if (name === "mock-forbidden") {
        fail("INVALID_INPUT", "A mock project can't have this name.", name);
      }
      if (template === "mock-phone") {
        return {
          path,
          adds,
          creates,
          changes,
          git,
          notes,
          commands: [[tool, "install", "--ignore-scripts"]],
          tool: "mock-template 7.8.9 with Mock tool 1.2.3",
          download: { name: "mock-template 7.8.9", packages: 1, runs: false },
        };
      }
      if (template !== "mock-web") {
        const commands = [[tool, "new", template, "--name", name]];
        return {
          path,
          commands,
          tool: "Mock tool 1.2.3",
          download: null,
          changes,
          creates,
          adds,
          git,
          notes,
        };
      }
      return {
        path,
        adds,
        creates,
        changes,
        git,
        notes,
        commands: [
          // As long as the real ones.
          [
            tool,
            "install",
            "--ignore-scripts",
            ...Array.from({ length: 12 }, (_, i) => `--mock-option-${String(i)}`),
          ],
          [tool, "/mock/data/create-mock.js", name],
        ],
        tool: "create-mock 4.5.6 with Mock tool 1.2.3",
        download: { name: "create-mock 4.5.6", packages: 12, runs: true },
      };
    },

    async create(value: unknown) {
      const { template, style, path, name, basics } = read(value);
      sessionStorage.setItem("devlab.mock.scaffoldBasics", JSON.stringify(basics));
      if (template === "mock-web") {
        if (localStorage.getItem(NO_DOWNLOAD_KEY) !== null) {
          fail("CANCELLED", "Cancelled. Nothing was downloaded.");
        }
        sessionStorage.setItem("devlab.mock.scaffoldStyle", style);
      }
      // Tests read what was asked for, and how often.
      const key = "devlab.mock.scaffoldCreated";
      sessionStorage.setItem(key, `${sessionStorage.getItem(key) ?? ""}${path};`);
      const failed = (code: string, message: string, leftover: typeof LEFTOVER | null) => ({
        path: null,
        kept: [],
        error: { code, message },
        leftover,
      });
      const cancelled = new Promise<true>((resolve) => {
        cancel = () => {
          resolve(true);
        };
      });
      try {
        await emit("scaffold://output", `Creating ${name} <b>here</b>`);
        const time = Number(localStorage.getItem(SLOW_KEY) ?? 100);
        const waited = new Promise<false>((resolve) => {
          setTimeout(() => {
            resolve(false);
          }, time);
        });
        if (await Promise.race([cancelled, waited])) {
          return failed("CANCELLED", "Cancelled.", LEFTOVER);
        }
        const mode = localStorage.getItem(MODE_KEY);
        if (mode === "fails" || mode === "empty") {
          await emit("scaffold://output", "The mock tool says no.");
          const message = "The tool didn't finish successfully. Its output says why.";
          return failed("LAUNCH_FAILED", message, mode === "fails" ? LEFTOVER : null);
        }
        const kept = localStorage.getItem(KEPT_KEY) !== null ? ["README.md"] : [];
        return { path, kept, error: null, leftover: null };
      } finally {
        cancel = null;
      }
    },

    cancel() {
      const found = cancel !== null;
      cancel?.();
      return found;
    },

    trash(id: string) {
      if (localStorage.getItem(NO_TRASH_KEY) !== null) {
        fail("IO", "Couldn't move this to the Recycle Bin, so nothing was deleted.");
      }
      sessionStorage.setItem("devlab.mock.scaffoldTrashed", id);
      return null;
    },
  };
}
