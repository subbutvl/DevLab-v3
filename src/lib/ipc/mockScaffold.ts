import { emit } from "@tauri-apps/api/event";
import { z } from "zod";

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

const STYLES = [
  { id: "none", label: "No CSS framework" },
  { id: "mock-css", label: "Mock CSS" },
];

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
    const style = z
      .string()
      .nullable()
      .parse(fields.get("style") ?? null);
    if ((text("template") === "mock-web") !== STYLES.some(({ id }) => id === style)) {
      fail("INVALID_INPUT", "This template doesn't have this choice.");
    }
    const path = `${parent}/${text("name")}`;
    const basics = basicsSchema.parse(fields.get("basics"));
    const adds = [
      ...(basics.readme === null ? [] : ["README.md"]),
      ...(basics.gitignore ? [".gitignore"] : []),
      ...(basics.editorconfig ? [".editorconfig"] : []),
      ...(basics.license === null ? [] : ["LICENSE"]),
    ];
    return { template: text("template"), style, name: text("name"), path, basics, adds };
  };

  return {
    templates: () => [
      {
        id: "mock-api",
        label: "Mock API",
        description: "An API for tests",
        styles: [],
        basics: ALL_BASICS,
      },
      {
        id: "mock-app",
        label: "Mock app",
        description: "An app for tests",
        styles: [],
        basics: [],
      },
      {
        id: "mock-web",
        label: "Mock web",
        description: "Downloads its tool",
        styles: STYLES,
        basics: ["license"],
      },
    ],

    plan(value: unknown) {
      const { template, style, name, path, adds } = read(value);
      const git = localStorage.getItem(GIT_KEY) ?? "available";
      const tool = "/mock/Program Files/tool";
      if (template !== "mock-web") {
        const commands = [[tool, "new", template, "--name", name]];
        return { path, commands, tool: "Mock tool 1.2.3", download: null, changes: [], adds, git };
      }
      return {
        path,
        adds,
        git,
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
        download: { name: "create-mock 4.5.6", packages: 12 },
        changes: style === "mock-css" ? ["mock.config", "src/mock.css"] : [],
      };
    },

    async create(value: unknown) {
      const { template, style, path, name, basics } = read(value);
      sessionStorage.setItem("devlab.mock.scaffoldBasics", JSON.stringify(basics));
      if (template === "mock-web") {
        if (localStorage.getItem(NO_DOWNLOAD_KEY) !== null) {
          fail("CANCELLED", "Cancelled. Nothing was downloaded.");
        }
        sessionStorage.setItem("devlab.mock.scaffoldStyle", String(style));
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
