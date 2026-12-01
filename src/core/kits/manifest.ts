import { z } from "zod";

/**
 * `.devlab/kit.json` in a project: which of its files come from the library, and how they
 * were (ADR-0005). A project can come from anyone, so it's untrusted too.
 */

export const MANIFEST_PATH = ".devlab/kit.json";
const VERSION = 1;

const fileSchema = z.looseObject({
  itemId: z.string().min(1).max(200),
  /** The file in the item. */
  file: z.string().min(1).max(300),
  /** The slug of the kit. */
  kit: z.string().max(100),
  targetPath: z.string().min(1).max(300),
  mode: z.literal("track"),
  /** The library's commit, or null if the file wasn't exactly as committed. */
  sourceCommit: z
    .string()
    .regex(/^[0-9a-f]{40}([0-9a-f]{24})?$/)
    .nullable(),
  /**
   * Of the library's text with this project's placeholders, as it was applied. Not of what
   * was written: after merging by hand, those differ, and the file counts as changed here.
   */
  appliedHash: z.string().regex(/^sha256:[0-9a-f]{64}$/),
});

/** Unknown fields are kept when it's saved. */
const manifestSchema = z.looseObject({
  version: z.literal(VERSION),
  library: z.looseObject({
    name: z.string().max(200),
    /** Without credentials. */
    remote: z.string().max(500).nullable(),
  }),
  kits: z.array(z.string().max(100)).max(500),
  files: z.array(fileSchema).max(2_000),
});

export type Manifest = z.output<typeof manifestSchema>;
export type TrackedFile = z.output<typeof fileSchema>;

/** Null if it isn't valid. Then nothing is tracked, so nothing in it is lost. */
export function parseManifest(json: string): Manifest | null {
  try {
    const parsed = manifestSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function formatManifest(manifest: Manifest): string {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export interface ManifestChange {
  library: Manifest["library"];
  kit: string;
  /** Files to track from now on. They replace what is known about the same paths. */
  track: readonly TrackedFile[];
  /** Paths that a copy replaced, so they aren't linked to the library any more. */
  detach: readonly string[];
}

/** Null if there is nothing to write. `current` is null if there is no manifest yet. */
export function updateManifest(current: Manifest | null, change: ManifestChange): Manifest | null {
  const { library, kit, track, detach } = change;
  const replaced = [...detach, ...track.map((file) => file.targetPath)];
  const kept = (current?.files ?? []).filter(
    (file) => !replaced.some((path) => same(path, file.targetPath)),
  );
  if (track.length === 0 && kept.length === (current?.files.length ?? 0)) return null;

  const files = [...kept, ...track].sort((a, b) =>
    a.targetPath < b.targetPath ? -1 : a.targetPath > b.targetPath ? 1 : 0,
  );
  const kits = new Set(current?.kits ?? []);
  if (track.length > 0) kits.add(kit);
  return {
    ...current,
    version: VERSION,
    // Detaching alone doesn't say anything about the library.
    library: track.length > 0 || !current ? { ...current?.library, ...library } : current.library,
    kits: [...kits].sort(),
    files,
  };
}
