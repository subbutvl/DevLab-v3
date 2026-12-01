import type { DriftState } from "@/core/kits/drift";

export const DRIFT_LABELS: Record<DriftState, { label: string; hint: string; warn: boolean }> = {
  "in-sync": {
    label: "In sync",
    hint: "The project and the library have the same content.",
    warn: false,
  },
  "update-available": {
    label: "Update available",
    hint: "The library's version or this project's details changed. The file here didn't.",
    warn: true,
  },
  "local-changes": {
    label: "Changed here",
    hint: "The file was changed in this project. There is nothing new in the library.",
    warn: false,
  },
  diverged: {
    label: "Both changed",
    hint: "The file was changed here, and there is something new in the library.",
    warn: true,
  },
  missing: {
    label: "Missing here",
    hint: "The file isn't in this project any more.",
    warn: true,
  },
  unknown: { label: "Can't be compared", hint: "", warn: true },
};
