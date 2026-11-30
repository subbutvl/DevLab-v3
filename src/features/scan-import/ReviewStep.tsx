import { toast } from "sonner";
import type { ImportItem } from "@/db/projects";
import type { ScanRootWithCount } from "@/db/scanRoots";
import { usePreferences } from "@/features/preferences";
import { useWorkspaces } from "@/features/workspaces";
import { pluralize } from "@/lib/utils/format";
import { ReviewTable } from "./ReviewTable";
import type { ScanReview } from "./useScanImport";

export interface ReviewStepProps {
  review: ScanReview;
  roots: ScanRootWithCount[];
  runImport: (items: ImportItem[]) => Promise<number>;
  onDone: (imported: number) => void;
  onCancel: () => void;
}

/** The review of new projects. Import failures show up as the flow's error state. */
export function ReviewStep({ review, roots, runImport, onDone, onCancel }: ReviewStepProps) {
  const workspaces = useWorkspaces();
  const { query: preferences } = usePreferences();

  if (workspaces.isError) {
    return (
      <p role="alert" className="text-small text-destructive">
        Couldn't load workspaces: {workspaces.error.message}
      </p>
    );
  }
  // The table picks its workspace once. If the preferences fail to load, use the defaults.
  if (!workspaces.data || preferences.isPending) {
    return <p className="text-small text-muted-foreground">Loading workspaces…</p>;
  }

  return (
    <div className="flex min-h-0 flex-col gap-2">
      <p className="text-small text-muted-foreground">
        Found {pluralize(review.drafts.length, "new project")}. Uncheck any you don't want in
        DevLab.
      </p>
      <ReviewTable
        drafts={review.drafts}
        roots={roots}
        workspaces={workspaces.data}
        defaultWorkspaceId={preferences.data?.defaultWorkspaceId ?? null}
        importing={review.importing}
        onCancel={onCancel}
        onImport={(items) => {
          runImport(items).then(
            (count) => {
              toast.success(`Imported ${pluralize(count, "project")}`);
              onDone(count);
            },
            () => undefined, // shown by the error state
          );
        }}
      />
    </div>
  );
}
