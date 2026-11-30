import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { z } from "zod";
import { call, msToIso } from "./call";

export const scanCandidateSchema = z
  .object({
    rootId: z.string(),
    path: z.string(),
    markersFound: z.array(z.string()),
    hasGit: z.boolean(),
    dirMtimeMs: z.number().nullable(),
  })
  .transform(({ dirMtimeMs, ...rest }) => ({ ...rest, dirModifiedAt: msToIso(dirMtimeMs) }));

/** A folder the scanner thinks is a project; `core/scanning` turns it into a Project. */
export type ScanCandidate = z.output<typeof scanCandidateSchema>;

export const scanResultSchema = z.object({
  candidates: z.array(scanCandidateSchema),
  cancelled: z.boolean(),
});

export type ScanResult = z.output<typeof scanResultSchema>;

export const scanProgressSchema = z.object({
  scanId: z.string(),
  rootId: z.string(),
  rootIndex: z.number().int(),
  rootCount: z.number().int(),
  dirsVisited: z.number().int(),
  candidatesFound: z.number().int(),
});

export type ScanProgress = z.infer<typeof scanProgressSchema>;

export const SCAN_PROGRESS_EVENT = "scan://progress";

export interface ScanRootsInput {
  /** Caller-chosen id, used to cancel and to match progress events. */
  scanId: string;
  /** Each root is scanned to its own depth. */
  roots: { id: string; maxDepth: number }[];
  /** Union of every provider's markers (file names, `*` globs or relative paths). */
  markers: string[];
  /** Union of every provider's artifact folders plus user ignore patterns. */
  skipDirs: string[];
}

export function scanRoots(input: ScanRootsInput): Promise<ScanResult> {
  return call("scan_roots", scanResultSchema, { ...input });
}

/** Resolves to false if the scan had already finished. */
export function cancelScan(scanId: string): Promise<boolean> {
  return call("scan_cancel", z.boolean(), { scanId });
}

export function onScanProgress(handler: (progress: ScanProgress) => void): Promise<UnlistenFn> {
  return listen<unknown>(SCAN_PROGRESS_EVENT, (event) => {
    const parsed = scanProgressSchema.safeParse(event.payload);
    if (parsed.success) handler(parsed.data);
  });
}
