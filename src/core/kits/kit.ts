import { z } from "zod";
import { DESCRIPTION_MAX, NAME_MAX, slugify, type LibraryItem } from "../library/item";
import { targetProblem } from "./targets";

/** Kits: `kits/<slug>.json` in the library. Rust checks every write again. */

/** Rust doesn't write more at once. */
export const MAX_KIT_FILES = 200;

const entrySchema = z.looseObject({
  /** "rules/claude-react" */
  itemId: z.string().min(1).max(200),
  /** The file in the item. */
  file: z.string().min(1).max(300),
  /** Where it goes in the project. */
  targetPath: z.string().max(300),
});

/** A library can come from anyone. Unknown fields are kept when it's saved. */
const kitSchema = z.looseObject({
  id: z.string(),
  name: z.string().trim().min(1).max(NAME_MAX),
  description: z.string().max(DESCRIPTION_MAX).default(""),
  items: z.array(entrySchema).max(MAX_KIT_FILES).default([]),
});

export type KitDetails = z.output<typeof kitSchema>;
export type KitEntry = z.output<typeof entrySchema>;

export interface Kit {
  slug: string;
  /** Its name, or the name of its file if its content isn't valid. */
  name: string;
  /** Null if its content can't be read or isn't valid. */
  details: KitDetails | null;
  /** To save it. Null if it can't be read. */
  version: string | null;
}

export function readKit(raw: { slug: string; json: string | null; version: string | null }): Kit {
  let details: KitDetails | null = null;
  if (raw.json !== null) {
    try {
      const parsed = kitSchema.safeParse(JSON.parse(raw.json));
      // A copied kit still has the old id.
      if (parsed.success && parsed.data.id === raw.slug) details = parsed.data;
    } catch {
      // not JSON. The kit is shown with this problem.
    }
  }
  return { slug: raw.slug, name: details?.name ?? raw.slug, details, version: raw.version };
}

export function formatKit(details: KitDetails): string {
  return `${JSON.stringify(details, null, 2)}\n`;
}

/** What the user edits. */
export interface KitFields {
  name: string;
  description: string;
  items: readonly KitEntry[];
}

/** For a new kit, pass null. Its name decides its file. */
export function withKitFields(details: KitDetails | null, fields: KitFields): KitDetails {
  return {
    ...(details ?? { id: slugify(fields.name) }),
    name: fields.name.trim(),
    description: fields.description.trim(),
    items: fields.items.map((item) => ({ ...item, targetPath: item.targetPath.trim() })),
  };
}

/** Why this entry can't be used, or null. `others` are the entries before it. */
export function entryProblem(entry: KitEntry, others: readonly KitEntry[]): string | null {
  const path = entry.targetPath.trim();
  const problem = targetProblem(path);
  if (problem !== null) return problem;
  const lower = path.toLowerCase();
  for (const other of others) {
    const otherPath = other.targetPath.trim().toLowerCase();
    if (otherPath === lower) return "Another file in this kit has the same path.";
    if (lower.startsWith(`${otherPath}/`) || otherPath.startsWith(`${lower}/`)) {
      return "A file can't also be a folder.";
    }
  }
  return null;
}

/** Returns a message for the user, or null if the kit can be saved. */
export function validateKit({ name, description, items }: KitFields): string | null {
  if (name.trim() === "") return "Enter a name.";
  if (name.trim().length > NAME_MAX) return `Use at most ${String(NAME_MAX)} characters.`;
  if (slugify(name) === "") return "Use at least one letter from a to z, or a digit, in the name.";
  if (description.length > DESCRIPTION_MAX) {
    return `Use at most ${String(DESCRIPTION_MAX)} characters for the description.`;
  }
  if (items.length === 0) return "Add at least one file.";
  if (items.length > MAX_KIT_FILES) return `Use at most ${String(MAX_KIT_FILES)} files.`;
  const bad = items.some((item, index) => entryProblem(item, items.slice(0, index)) !== null);
  return bad ? "Some paths need to be fixed." : null;
}

/** Where a file usually goes: the item's own target, or its name. */
export function suggestTarget(item: LibraryItem, file: string): string {
  const [target] = item.details?.targets ?? [];
  return item.files.length === 1 && target !== undefined ? target : file;
}
