/** Tag rules (PRD 1.12). Tags differing only in case are the same tag. */

export const TAG_MAX_LENGTH = 30;

function sameTag(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

export function hasTag(tags: readonly string[], tag: string): boolean {
  return tags.some((item) => sameTag(item, tag));
}

/**
 * Cleans up a typed tag. If the same tag is already used (`known`), its spelling wins, so
 * "react" and "React" don't both show up. Returns null if nothing is left.
 */
export function normalizeTag(input: string, known: readonly string[]): string | null {
  const tag = input
    .normalize("NFC")
    .replace(/[\s\p{Cc}\p{Cf}]+/gu, " ")
    .trim();
  if (tag === "") return null;
  return known.find((item) => sameTag(item, tag)) ?? tag;
}

/** Returns an error message, or null if the tag is valid. */
export function validateTag(tag: string | null): string | null {
  if (tag === null) return "Enter a tag.";
  return tag.length > TAG_MAX_LENGTH ? `Use at most ${TAG_MAX_LENGTH} characters.` : null;
}

/** Adds a tag unless it's already there, and keeps the tags in order. */
export function withTag(tags: readonly string[], tag: string): string[] {
  return hasTag(tags, tag) ? [...tags] : sortTags([...tags, tag]);
}

export function withoutTag(tags: readonly string[], tag: string): string[] {
  return tags.filter((item) => !sameTag(item, tag));
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export function sortTags(tags: readonly string[]): string[] {
  return [...tags].sort(collator.compare);
}

/** Every tag in use, once, for suggestions. */
export function tagsInUse(projects: readonly { tags: readonly string[] }[]): string[] {
  const found = new Map<string, string>();
  for (const tag of projects.flatMap((project) => project.tags)) {
    const key = tag.toLowerCase();
    if (!found.has(key)) found.set(key, tag);
  }
  return sortTags([...found.values()]);
}
