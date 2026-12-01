/**
 * The files of the mock projects, for the Files tab in the browser build. All projects share
 * them. They are kept in memory, and can be changed.
 */

import { MOCK_CONTEXT_TEXTS, readMockContext } from "./mockContext";

interface MockEntry {
  name: string;
  kind: "folder" | "file" | "link";
  ignored: boolean;
}

/** A red pixel. */
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";

const entry = (name: string, kind: MockEntry["kind"] = "file", ignored = false): MockEntry => ({
  name,
  kind,
  ignored,
});

/** More than fit in one listing. */
const LARGE_FOLDER = 2_500;
const MAX_ENTRIES = 2_000;

/** Set this in localStorage to make the folder "broken" work again. */
const FIXED_KEY = "devlab.mock.folderFixed";
/** Set in localStorage to a path: applying a kit can't write this file. */
const KIT_FAILS_KEY = "devlab.mock.kitFails";
/** Set in localStorage: the project's kit file can't be saved. */
const MANIFEST_FAILS_KEY = "devlab.mock.manifestFails";
const MANIFEST = ".devlab/kit.json";
/** Set this in localStorage to make deleting fail, as if the Recycle Bin were off. */
const NO_TRASH_KEY = "devlab.mock.noTrash";
/**
 * Acts as another program. Set it in localStorage to `{ "file": …, "text": … }`; without a
 * text, the file is deleted. It's applied once, before the next command.
 */
const EXTERNAL_KEY = "devlab.mock.externalChange";

const EDITABLE = /(\.(md|markdown|json|ya?ml|toml|txt)|^\.env(\..*)?)$/i;

function fail(code: string, message: string): never {
  // Rejects with the same plain { code, message } shape Rust sends.
  // eslint-disable-next-line @typescript-eslint/only-throw-error
  throw { code, message };
}

const join = (folder: string, name: string) => (folder === "" ? name : `${folder}/${name}`);

function split(path: string): { folder: string; name: string } {
  const at = path.lastIndexOf("/");
  return { folder: path.slice(0, Math.max(at, 0)), name: path.slice(at + 1) };
}

/** `projectFiles` has the files that other mock commands read as well, by absolute path. */
export function createMockFiles(projectFiles: Readonly<Record<string, string>>) {
  const folders = new Map<string, MockEntry[]>([
    [
      "",
      [
        entry("docs", "folder"),
        entry("large", "folder"),
        entry("node_modules", "folder"),
        entry("src", "folder"),
        entry("broken", "folder"),
        entry("debug.log", "file", true),
        entry("data.bin"),
        entry("logo.png"),
        entry("mixed.md"),
        entry("outside", "link"),
        entry("package.json"),
        entry("README.md"),
        entry("video.txt"),
      ],
    ],
    ["docs", [entry("guide.md"), entry("images", "folder")]],
    ["docs/images", []],
    ["node_modules", [entry("react", "folder")]],
    ["node_modules/react", [entry("index.js")]],
    ["src", [entry("main.ts"), entry("long.ts")]],
  ]);

  const texts = new Map<string, string>([
    ...Object.entries(MOCK_CONTEXT_TEXTS),
    [
      "docs/guide.md",
      "# Guide\n\nBack to [the code](../src/main.ts), [the readme](/README.md#usage) " +
        "or [outside](../../secret.txt).\n",
    ],
    [
      "src/main.ts",
      '// Starts the app\nexport const answer: number = 42;\nconsole.log("ready");\n',
    ],
    [
      "src/long.ts",
      Array.from(
        { length: 20_000 },
        (_, index) => `export const value${String(index + 1)} = ${String(index + 1)};`,
      ).join("\n"),
    ],
    ["debug.log", "Started\n"],
    ["mixed.md", "Windows\r\nUnix\n"],
    ["node_modules/react/index.js", "module.exports = {};\n"],
  ]);
  for (const name of ["package.json", "README.md"]) {
    const text = projectFiles[`/mock/projects/web-app/${name}`];
    if (text !== undefined) texts.set(name, text);
  }

  /** Like the hash in Rust, it depends on the content. */
  const versionOf = (text: string) => `${String(text.length)}:${text.slice(0, 200)}`;

  const removeEntry = (path: string) => {
    const { folder, name } = split(path);
    const list = folders.get(folder) ?? [];
    folders.set(
      folder,
      list.filter((item) => item.name !== name),
    );
    for (const map of [folders, texts]) {
      for (const key of [...map.keys()]) {
        if (key === path || key.startsWith(`${path}/`)) map.delete(key);
      }
    }
  };
  const addFile = (path: string, text: string) => {
    const { folder, name } = split(path);
    const list = folders.get(folder) ?? [];
    if (!list.some((item) => item.name === name)) folders.set(folder, [...list, entry(name)]);
    texts.set(path, text);
  };

  const checkVersion = (path: string, expected: unknown) => {
    const text = texts.get(path);
    if ((text === undefined ? null : versionOf(text)) !== (expected ?? null)) {
      fail("CONFLICT", "This file was changed by another program.");
    }
  };
  const writeKitFile = (path: string, text: string) => {
    addFile(path, text);
    // Tests read what was written.
    sessionStorage.setItem(`devlab.mock.kitFile:${path}`, text);
  };

  const applyExternalChange = () => {
    const change = localStorage.getItem(EXTERNAL_KEY);
    if (change === null) return;
    localStorage.removeItem(EXTERNAL_KEY);
    const parsed: unknown = JSON.parse(change);
    if (typeof parsed !== "object" || parsed === null || !("file" in parsed)) return;
    const file = String(parsed.file);
    if ("text" in parsed) addFile(file, String(parsed.text));
    else removeEntry(file);
  };

  const ensureFree = (folder: string, name: string) => {
    const list = folders.get(folder) ?? fail("NOT_FOUND", "Couldn't find this folder.");
    if (list.some((item) => item.name.toLowerCase() === name.toLowerCase())) {
      fail("CONFLICT", "There is already a file or folder with this name.");
    }
  };

  return {
    applyKit(files: unknown) {
      if (!Array.isArray(files)) return fail("INVALID_INPUT", "No files.");
      const list = files.map((file: unknown) => {
        const value = new Map<string, unknown>(
          typeof file === "object" && file !== null ? Object.entries(file) : [],
        );
        return {
          path: String(value.get("path")),
          text: String(value.get("text")),
          expected: value.get("expected"),
        };
      });
      for (const { path, expected } of list) checkVersion(path, expected);
      const written: string[] = [];
      for (const { path, text } of list) {
        if (localStorage.getItem(KIT_FAILS_KEY) === path) {
          const error = { code: "IO", message: "It's open in another program." };
          return { written, failed: { path, error } };
        }
        writeKitFile(path, text);
        written.push(path);
      }
      return { written, failed: null };
    },

    saveManifest(text: string, expected: unknown) {
      if (localStorage.getItem(MANIFEST_FAILS_KEY) !== null) {
        fail("IO", "Couldn't save the file.");
      }
      checkVersion(MANIFEST, expected);
      writeKitFile(MANIFEST, text);
      return { version: versionOf(text), sizeBytes: text.length, modifiedMs: Date.now() };
    },

    read: (path: string): string | undefined => texts.get(path),

    list(folder: string) {
      applyExternalChange();
      if (folder === "large") {
        const entries = Array.from({ length: MAX_ENTRIES }, (_, index) =>
          entry(`file-${String(index + 1).padStart(4, "0")}.txt`),
        );
        return { entries, total: LARGE_FOLDER };
      }
      if (folder === "broken") {
        if (localStorage.getItem(FIXED_KEY) === null) fail("IO", "Couldn't open this folder.");
        return { entries: [entry("fixed.txt")], total: 1 };
      }
      const entries = folders.get(folder) ?? fail("NOT_FOUND", "Couldn't open this folder.");
      return { entries, total: entries.length };
    },

    open(file: string) {
      applyExternalChange();
      const opened = (content: object, sizeBytes: number) => ({
        content,
        sizeBytes,
        modifiedMs: Date.UTC(2026, 0, 2),
      });
      if (file === "outside") fail("NOT_ALLOWED", "DevLab doesn't follow links.");
      if (file === "logo.png") return opened({ kind: "image", mime: "image/png", data: PNG }, 70);
      if (file === "data.bin") return opened({ kind: "binary" }, 2_048);
      if (file === "video.txt") return opened({ kind: "tooLarge" }, 5 * 1024 * 1024);
      if (folders.has(file)) return opened({ kind: "folder" }, 0);
      const text =
        texts.get(file) ?? readMockContext(file) ?? fail("NOT_FOUND", "Couldn't open this file.");
      const locked = !EDITABLE.test(split(file).name)
        ? "type"
        : file === "mixed.md"
          ? "mixedLineEndings"
          : null;
      return opened({ kind: "text", text, version: versionOf(text), locked }, text.length);
    },

    save(file: string, text: string, expected: string | null) {
      applyExternalChange();
      const current = texts.get(file);
      if (expected !== null && current === undefined) {
        fail("CONFLICT", "This file was moved or deleted.");
      }
      if (expected !== null && current !== undefined && versionOf(current) !== expected) {
        fail("CONFLICT", "This file was changed by another program.");
      }
      addFile(file, text);
      return { version: versionOf(text), sizeBytes: text.length, modifiedMs: Date.now() };
    },

    create(folder: string, name: string, kind: string) {
      ensureFree(folder, name);
      const path = join(folder, name);
      if (kind === "file") addFile(path, "");
      else {
        folders.set(folder, [...(folders.get(folder) ?? []), entry(name, "folder")]);
        folders.set(path, []);
      }
      return path;
    },

    rename(path: string, name: string) {
      const { folder, name: oldName } = split(path);
      if (name.toLowerCase() !== oldName.toLowerCase()) ensureFree(folder, name);
      const target = join(folder, name);
      folders.set(
        folder,
        (folders.get(folder) ?? []).map((item) =>
          item.name === oldName ? { ...item, name } : item,
        ),
      );
      const move = <T>(map: Map<string, T>) => {
        for (const [key, value] of [...map]) {
          if (key !== path && !key.startsWith(`${path}/`)) continue;
          map.delete(key);
          map.set(target + key.slice(path.length), value);
        }
      };
      move(folders);
      move(texts);
      return target;
    },

    contents(path: string) {
      const inside = (key: string) => key.startsWith(`${path}/`);
      return {
        files: [...texts.keys()].filter(inside).length,
        folders: [...folders.keys()].filter(inside).length,
        more: false,
        repository: path === "docs",
      };
    },

    trash(path: string) {
      if (localStorage.getItem(NO_TRASH_KEY) !== null) {
        fail("IO", "Couldn't move this to the Recycle Bin, so nothing was deleted.");
      }
      removeEntry(path);
      return null;
    },
  };
}
