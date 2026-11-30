import { TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useGitBannerDismissed, useGitVersion } from "./queries";

/** Says once that git is missing (SPEC-phase-1.md §8). The Git column is hidden as well. */
export function GitMissingBanner() {
  const version = useGitVersion();
  const { query: dismissed, dismiss } = useGitBannerDismissed();

  if (version.data !== null || dismissed.data !== false) return null;

  return (
    <div
      role="status"
      className="flex items-center gap-2 border-b bg-amber-500/10 px-4 py-1.5 text-small"
    >
      <TriangleAlert className="size-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
      <p className="flex-1">
        Git isn't installed, so DevLab can't show branches, changes or commit dates. Install git,
        then check again.
      </p>
      <Button
        variant="outline"
        size="xs"
        disabled={version.isFetching}
        onClick={() => void version.refetch()}
      >
        Check again
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        title="Dismiss"
        aria-label="Dismiss"
        onClick={() => {
          dismiss.mutate();
        }}
      >
        <X aria-hidden />
      </Button>
    </div>
  );
}
