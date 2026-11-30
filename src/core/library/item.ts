import { z } from "zod";
import { ITEM_TYPES, type ItemType } from "../context/patterns";
import { validateFileName } from "../files/names";
import { basename } from "../paths";
import { normalizeTag, sortTags, TAG_MAX_LENGTH, withTag } from "../tags";

/** The items of the library (SPEC-phase-3.md §4). Rust checks every write again. */

export const NAME_MAX = 80;
export const DESCRIPTION_MAX = 500;
const MAX_TAGS = 20;
const SLUG_MAX = 60;

/** `item.json`. A library can come from anyone. Unknown fields are kept when it's saved. */
const detailsSchema = z.looseObject({
  id: z.string(),
  type: z.enum(ITEM_TYPES),
  name: z.string().trim().min(1).max(NAME_MAX),
  description: z.string().max(DESCRIPTION_MAX).default(""),
  tags: z.array(z.string().min(1).max(TAG_MAX_LENGTH)).max(MAX_TAGS).default([]),
  /** Where the file usually goes in a project. */
  targets: z.array(z.string().max(300)).max(10).default([]),
  placeholders: z.array(z.string().max(100)).max(20).default([]),
});

export type ItemDetails = z.output<typeof detailsSchema>;

/** An item as Rust lists it. */
export interface RawItem {
  type: string;
  slug: string;
  json: string | null;
  version: string | null;
  files: { path: string; sizeBytes: number }[];
}

export interface LibraryItem {
  /** "rules/claude-react", unique in the library. */
  id: string;
  type: ItemType;
  slug: string;
  /** Its name, or the name of its folder if the details aren't valid. */
  name: string;
  /** Null if `item.json` is missing or isn't valid. */
  details: ItemDetails | null;
  /** To save `item.json`. Null if it can't be read. */
  version: string | null;
  files: { path: string; sizeBytes: number }[];
}

/** Null if Rust sends a type that this version doesn't know. */
export function readItem(raw: RawItem): LibraryItem | null {
  const type = ITEM_TYPES.find((item) => item === raw.type);
  if (!type) return null;
  const id = `${raw.type}/${raw.slug}`;
  const details = readDetails(raw.json, id, type);
  return {
    id,
    type,
    slug: raw.slug,
    name: details?.name ?? raw.slug,
    details,
    version: raw.version,
    files: raw.files,
  };
}

function readDetails(json: string | null, id: string, type: ItemType): ItemDetails | null {
  if (json === null) return null;
  try {
    const parsed = detailsSchema.safeParse(JSON.parse(json));
    // A copied item still has the old id.
    return parsed.success && parsed.data.id === id && parsed.data.type === type
      ? parsed.data
      : null;
  } catch {
    return null; // not JSON. The item is shown with this problem.
  }
}

/** The content of `item.json`. */
export function formatDetails(details: ItemDetails): string {
  return `${JSON.stringify(details, null, 2)}\n`;
}

/** The path of a file of an item, for the commands. */
export function itemPath(item: Pick<LibraryItem, "id">, file: string): string {
  return `items/${item.id}/${file}`;
}

/** The folder name: "Claude & React" becomes "claude-react". Can be empty. */
export function slugify(name: string): string {
  const slug = name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, SLUG_MAX)
    .replace(/-+$/, "");
  // Names that Windows reserves, such as "con".
  return slug !== "" && validateFileName(slug) !== null ? `${slug}-item` : slug;
}

/** What the user types. */
export interface ItemFields {
  name: string;
  description: string;
  /** Separated by commas. */
  tags: string;
}

/** Returns a message for the user, or null if the fields are valid. */
export function validateFields({ name, description, tags }: ItemFields): string | null {
  if (name.trim() === "") return "Enter a name.";
  if (name.trim().length > NAME_MAX) return `Use at most ${String(NAME_MAX)} characters.`;
  if (slugify(name) === "") return "Use at least one letter from a to z, or a digit, in the name.";
  if (description.length > DESCRIPTION_MAX) {
    return `Use at most ${String(DESCRIPTION_MAX)} characters for the description.`;
  }
  const parsed = parseTags(tags);
  if (parsed.length > MAX_TAGS) return `Use at most ${String(MAX_TAGS)} tags.`;
  if (parsed.some((tag) => tag.length > TAG_MAX_LENGTH)) {
    return `Use at most ${String(TAG_MAX_LENGTH)} characters for each tag.`;
  }
  return null;
}

/** "b, a, A" becomes ["a", "b"]. */
export function parseTags(text: string): string[] {
  let tags: string[] = [];
  for (const part of text.split(",")) {
    const tag = normalizeTag(part, tags);
    if (tag !== null) tags = withTag(tags, tag);
  }
  return sortTags(tags);
}

/** Puts the fields into the details, and keeps the rest of them. */
export function withFields(details: ItemDetails, fields: ItemFields): ItemDetails {
  return {
    ...details,
    name: fields.name.trim(),
    description: fields.description.trim(),
    tags: parseTags(fields.tags),
  };
}

/** The details of a new item. Its name decides its folder. */
export function newDetails(type: ItemType, fields: ItemFields, target: string): ItemDetails {
  const base = { id: `${type}/${slugify(fields.name)}`, type, targets: [target], placeholders: [] };
  return withFields({ ...base, name: "", description: "", tags: [] }, fields);
}

const TEXT_FILE = /\.(md|markdown|mdc|txt|json|ya?ml|toml)$/i;
const RULES_FILE = /^\.(cursorrules|windsurfrules)$/i;

/** Why a file can't be in the library or be edited there, or null (ADR-0009 §4). */
export function libraryFileProblem(path: string): string | null {
  const name = basename(path);
  const allowed = RULES_FILE.test(name) || (TEXT_FILE.test(name) && !/^\.env/i.test(name));
  return allowed ? null : "The library only takes text and settings files, such as .md and .json";
}

export interface ItemFilter {
  /** Every word has to be in the name, description, tags or folder name. */
  query: string;
  /** Null shows every type. */
  type: ItemType | null;
}

export function filterItems(
  items: readonly LibraryItem[],
  { query, type }: ItemFilter,
): LibraryItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((item) => {
    if (type !== null && item.type !== type) return false;
    const { description = "", tags = [] } = item.details ?? {};
    const text = [item.name, item.slug, description, ...tags].join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  });
}
