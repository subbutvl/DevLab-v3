/** The files of the mock projects, for the Files tab in the browser build. */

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

const FOLDERS: Record<string, MockEntry[]> = {
  "": [
    entry("docs", "folder"),
    entry("large", "folder"),
    entry("node_modules", "folder"),
    entry("src", "folder"),
    entry("broken", "folder"),
    entry("debug.log", "file", true),
    entry("data.bin"),
    entry("logo.png"),
    entry("outside", "link"),
    entry("package.json"),
    entry("README.md"),
    entry("video.txt"),
  ],
  docs: [entry("guide.md"), entry("images", "folder")],
  "docs/images": [],
  node_modules: [entry("react", "folder")],
  "node_modules/react": [entry("index.js")],
  src: [entry("main.ts"), entry("long.ts")],
};

const TEXTS: Record<string, string> = {
  "docs/guide.md":
    "# Guide\n\nBack to [the code](../src/main.ts), [the readme](/README.md#usage) " +
    "or [outside](../../secret.txt).\n",
  "src/main.ts": '// Starts the app\nexport const answer: number = 42;\nconsole.log("ready");\n',
  "src/long.ts": Array.from(
    { length: 20_000 },
    (_, index) => `export const value${String(index + 1)} = ${String(index + 1)};`,
  ).join("\n"),
  "debug.log": "Started\n",
  "node_modules/react/index.js": "module.exports = {};\n",
};

function fail(code: string, message: string): never {
  // Rejects with the same plain { code, message } shape Rust sends.
  // eslint-disable-next-line @typescript-eslint/only-throw-error
  throw { code, message };
}

/** Set this in localStorage to make the folder "broken" work again. */
const FIXED_KEY = "devlab.mock.folderFixed";

export function mockListFolder(folder: string) {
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
  const entries = FOLDERS[folder] ?? fail("NOT_FOUND", "Couldn't open this folder.");
  return { entries, total: entries.length };
}

/** `files` has the files that other mock commands can read as well, by relative path. */
export function mockOpenFile(file: string, files: (path: string) => string | undefined) {
  const opened = (content: object, sizeBytes: number) => ({
    content,
    sizeBytes,
    modifiedMs: Date.UTC(2026, 0, 2),
  });
  if (file === "outside") fail("NOT_ALLOWED", "DevLab doesn't follow links.");
  if (file === "logo.png") return opened({ kind: "image", mime: "image/png", data: PNG }, 70);
  if (file === "data.bin") return opened({ kind: "binary" }, 2_048);
  if (file === "video.txt") return opened({ kind: "tooLarge" }, 5 * 1024 * 1024);
  if (FOLDERS[file]) return opened({ kind: "folder" }, 0);
  const text = TEXTS[file] ?? files(file) ?? fail("NOT_FOUND", "Couldn't open this file.");
  return opened({ kind: "text", text }, text.length);
}
