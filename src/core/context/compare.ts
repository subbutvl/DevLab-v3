import { mapLimit } from "../utils/mapLimit";
import type { ContextFile } from "./find";
import { mayContainKeys, type ItemType } from "./patterns";
import { groupSimilar, lineSet, normalizeText, type Checkpoint } from "./similar";

/** Longer files aren't compared. */
export const MAX_COMPARED_BYTES = 256 * 1024;
/** For all files together, because their lines are kept in memory for a while. */
export const MAX_TOTAL_BYTES = 64 * 1024 * 1024;
/** Files read at the same time. */
const CONCURRENCY = 8;

/** Files with the same content. */
export interface ContextVersion {
  files: ContextFile[];
  /** With the main version. 1 can also mean the same lines in another order. */
  similarity: number;
}

/** Identical and similar files of one type. */
export interface ContextGroup {
  /** The key of the main version's first file. */
  key: string;
  type: ItemType;
  /** The main version is first: the one with the most files. Then the most similar ones. */
  versions: ContextVersion[];
  fileCount: number;
}

/** Why files weren't compared, and how many. */
export interface SkippedFiles {
  /** MCP settings. They aren't read, because they often contain keys. */
  keys: number;
  large: number;
  /** Reading more would need too much memory. */
  limit: number;
  /** Empty, or not text. */
  noText: number;
  unreadable: number;
}

export interface ContextComparison {
  /** With at least two files. The largest first. */
  groups: ContextGroup[];
  /** Compared, but nothing is like them. */
  alone: number;
  skipped: SkippedFiles;
}

export interface CompareOptions {
  /** Null if the file isn't text. Throws if it can't be read. */
  read: (file: ContextFile) => Promise<string | null>;
  onProgress?: (done: number, total: number) => void;
  checkpoint?: Checkpoint;
}

interface Content {
  type: ItemType;
  lines: ReadonlySet<string>;
  files: ContextFile[];
}

/** Finds files with the same or similar content. Only files of the same type can match. */
export async function compareContext(
  files: readonly ContextFile[],
  { read, onProgress, checkpoint = () => Promise.resolve() }: CompareOptions,
): Promise<ContextComparison> {
  const skipped: SkippedFiles = { keys: 0, large: 0, limit: 0, noText: 0, unreadable: 0 };
  const wanted = chooseFiles(files, skipped);

  let done = 0;
  const texts = await mapLimit(wanted, CONCURRENCY, async (file) => {
    await checkpoint();
    const text = await readText(file, read, skipped);
    done += 1;
    onProgress?.(done, wanted.length);
    return text;
  });

  const contents = new Map<string, Content>();
  for (const [index, file] of wanted.entries()) {
    const text = texts[index];
    if (text === null || text === undefined) continue;
    await checkpoint();
    const id = `${file.type}\n${text}`;
    const known = contents.get(id);
    if (known) known.files.push(file);
    else contents.set(id, { type: file.type, lines: lineSet(text), files: [file] });
  }

  const groups: ContextGroup[] = [];
  for (const type of new Set([...contents.values()].map((content) => content.type))) {
    const sameType = [...contents.values()]
      .filter((content) => content.type === type)
      // The order decides which versions become main ones. Sorting keeps equal ones in order.
      .sort((a, b) => b.files.length - a.files.length);
    groups.push(...(await groupContents(type, sameType, checkpoint)));
  }
  const compared = [...contents.values()].reduce((sum, { files: list }) => sum + list.length, 0);
  const found = groups
    .filter((group) => group.fileCount > 1)
    .sort((a, b) => b.fileCount - a.fileCount || (a.key < b.key ? -1 : 1));
  const grouped = found.reduce((sum, group) => sum + group.fileCount, 0);
  return { groups: found, alone: compared - grouped, skipped };
}

/** Decides from the sizes, before anything is read. */
function chooseFiles(files: readonly ContextFile[], skipped: SkippedFiles): ContextFile[] {
  let total = 0;
  return files.filter(({ type, sizeBytes }) => {
    if (mayContainKeys(type)) skipped.keys += 1;
    else if (sizeBytes > MAX_COMPARED_BYTES) skipped.large += 1;
    else if (total + sizeBytes > MAX_TOTAL_BYTES) skipped.limit += 1;
    else {
      total += sizeBytes;
      return true;
    }
    return false;
  });
}

/** The normalized text, or null if the file is skipped. */
async function readText(
  file: ContextFile,
  read: CompareOptions["read"],
  skipped: SkippedFiles,
): Promise<string | null> {
  let text: string | null;
  try {
    text = await read(file);
  } catch {
    skipped.unreadable += 1; // the page says how many
    return null;
  }
  // It may have grown since its size was read.
  if (text !== null && text.length > MAX_COMPARED_BYTES) {
    skipped.large += 1;
    return null;
  }
  const normalized = text === null ? "" : normalizeText(text);
  if (normalized.trim() === "") {
    skipped.noText += 1;
    return null;
  }
  return normalized;
}

async function groupContents(
  type: ItemType,
  contents: readonly Content[],
  checkpoint: Checkpoint,
): Promise<ContextGroup[]> {
  const members = await groupSimilar(
    contents.map((content) => content.lines),
    checkpoint,
  );
  const versions = new Map<number, ContextVersion[]>();
  for (const [index, { main, similarity }] of members.entries()) {
    const version = { files: contents[index]?.files ?? [], similarity };
    const list = versions.get(main);
    // A main version always comes before the others of its group.
    if (list) list.push(version);
    else versions.set(main, [version]);
  }
  return [...versions.values()].map(([main, ...others]) => {
    const sorted = others.sort(
      (a, b) => b.similarity - a.similarity || b.files.length - a.files.length,
    );
    const all = main ? [main, ...sorted] : sorted;
    return {
      key: main?.files[0]?.key ?? "",
      type,
      versions: all,
      fileCount: all.reduce((sum, version) => sum + version.files.length, 0),
    };
  });
}

/** How a file compares with the main version of its group. */
export function versionLabel(version: ContextVersion, isMain: boolean, isFirst: boolean): string {
  if (isMain) return isFirst ? "Main version" : "Same as main";
  // Different texts are never called 100% the same.
  if (version.similarity >= 1) return "Other order";
  return `${String(Math.floor(version.similarity * 100 + 1e-9))}% the same`;
}

/** "3 MCP settings (they can contain keys), 1 large file…", or null if none was skipped. */
export function describeSkipped(skipped: SkippedFiles): string | null {
  const parts = [
    { count: skipped.keys, text: "with MCP settings, which can contain keys" },
    { count: skipped.large, text: "over 256 KB" },
    { count: skipped.limit, text: "over the limit of 64 MB for all files" },
    { count: skipped.noText, text: "empty or not text" },
    { count: skipped.unreadable, text: "that couldn't be read" },
  ].filter(({ count }) => count > 0);
  if (parts.length === 0) return null;
  return parts.map(({ count, text }) => `${String(count)} ${text}`).join(", ");
}
