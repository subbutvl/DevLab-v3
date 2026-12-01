import { emit } from "@tauri-apps/api/event";

/** Creating projects in the browser build. New ones are like the mock project "web-app". */

/** Set in localStorage: "fails" (with something left), "empty" (nothing left) or "taken". */
const MODE_KEY = "devlab.mock.scaffold";
/** Set in localStorage: how long the tool takes, in ms. */
const SLOW_KEY = "devlab.mock.scaffoldSlow";
/** Set in localStorage: moving what is left to the trash fails. */
const NO_TRASH_KEY = "devlab.mock.scaffoldNoTrash";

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
    return { template: text("template"), name: text("name"), path: `${parent}/${text("name")}` };
  };

  return {
    templates: () => [
      { id: "mock-api", label: "Mock API", description: "An API for tests" },
      { id: "mock-app", label: "Mock app", description: "An app for tests" },
    ],

    plan(value: unknown) {
      const { template, name, path } = read(value);
      const command = ["/mock/Program Files/tool", "new", template, "--name", name];
      return { path, command, version: "1.2.3" };
    },

    async create(value: unknown) {
      const { path, name } = read(value);
      // Tests read what was asked for, and how often.
      const key = "devlab.mock.scaffoldCreated";
      sessionStorage.setItem(key, `${sessionStorage.getItem(key) ?? ""}${path};`);
      const failed = (code: string, message: string, leftover: typeof LEFTOVER | null) => ({
        path: null,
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
        return { path, error: null, leftover: null };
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
