import type { DriftState } from "@/core/kits/drift";

/** With the semantic colors of DESIGN-SYSTEM.md. */
export const DRIFT_LABELS: Record<DriftState, { label: string; hint: string; color: string }> = {
  "in-sync": {
    label: "In sync",
    hint: "The project and the library have the same content.",
    color: "text-emerald-700 dark:text-emerald-400",
  },
  "update-available": {
    label: "Update available",
    hint: "The library's version or this project's details changed. The file here didn't.",
    color: "text-sky-700 dark:text-sky-400",
  },
  "local-changes": {
    label: "Changed here",
    hint: "The file was changed in this project. There is nothing new in the library.",
    color: "text-amber-800 dark:text-amber-400",
  },
  diverged: {
    label: "Both changed",
    hint: "The file was changed here, and there is something new in the library.",
    color: "text-rose-700 dark:text-rose-400",
  },
  missing: {
    label: "Missing here",
    hint: "The file isn't in this project any more.",
    color: "text-amber-800 dark:text-amber-400",
  },
  unknown: { label: "Can't be compared", hint: "", color: "text-muted-foreground" },
};
