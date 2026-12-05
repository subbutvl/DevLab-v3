import type { Bucket, Finding } from "@/core/health/triage";
import type { GitSummary } from "@/core/types";
import { pluralize } from "@/lib/utils/format";

export const BUCKET_LABELS: Record<Bucket, string> = {
  "at-risk": "At risk",
  "safe-to-archive": "Safe to archive",
  dormant: "Dormant",
  active: "Active",
  archived: "Archived",
};

export const BUCKET_HINTS: Record<Bucket, string> = {
  "at-risk": "Not worked on lately, with work that exists only here or that DevLab can't check.",
  "safe-to-archive": "Stale, and everything is committed and pushed to a remote.",
  dormant: "Not worked on lately, with nothing that exists only here.",
  active: "Worked on lately.",
  archived: "Archived by you. Not in the other buckets.",
};

/** Full class names, so Tailwind can find them (DESIGN-SYSTEM.md → Semantic colors). */
export const BUCKET_DOTS: Record<Bucket, string> = {
  "at-risk": "bg-rose-500",
  "safe-to-archive": "bg-sky-500",
  dormant: "bg-amber-500",
  active: "bg-emerald-500",
  archived: "bg-muted-foreground",
};

/** A finding as a short phrase, with its count where git gave one. */
export function findingLabel(finding: Finding, git: GitSummary | null): string {
  switch (finding) {
    case "no-git":
      return "Not in git";
    case "git-unknown":
      return git === null ? "Git couldn't be read" : "Not checked yet";
    case "no-remote":
      return "No remote";
    case "unpushed": {
      const count = git?.unpushedCount ?? 0;
      return count >= 1000 ? "1000+ commits only here" : `${pluralize(count, "commit")} only here`;
    }
    case "uncommitted":
      return pluralize((git?.dirtyCount ?? 0) + (git?.untrackedCount ?? 0), "uncommitted file");
    case "stash":
      return pluralize(git?.stashCount ?? 0, "stash", "stashes");
  }
}

export const FINDING_HINTS: Record<Finding, string> = {
  "no-git": "The files exist only in this folder.",
  "git-unknown": "DevLab doesn't know yet what exists only here. Refresh the activity to check.",
  "no-remote": 'There is no remote called "origin", so the commits exist only here.',
  unpushed: "Commits on a local branch that no remote has.",
  uncommitted: "Changed or new files that aren't committed.",
  stash: "Changes put aside with git stash, which exist only here.",
};

/** A finding's name, without counts, for explanations. */
export const FINDING_NAMES: Record<Finding, string> = {
  "no-git": "Not in git",
  "git-unknown": "Git not checked",
  "no-remote": "No remote",
  unpushed: "Commits only here",
  uncommitted: "Uncommitted files",
  stash: "Stashes",
};
