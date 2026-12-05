import { AffectedList } from "@/components/common/AffectedList";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import type { CleanupReview } from "@/core/health/cleanup";
import type { Project } from "@/core/types";
import { formatBytes, pluralize } from "@/lib/utils/format";
import { TRASH_NAME } from "@/lib/utils/platform";

export interface CleanupConfirmProps {
  review: CleanupReview<Project>;
  onConfirm: () => void;
  onClose: () => void;
}

/** Lists every folder that will move to the trash, and those that stay (SPEC §1.4). */
export function CleanupConfirm({ review, onConfirm, onClose }: CleanupConfirmProps) {
  const count = pluralize(review.move.length, "build folder");
  return (
    <ConfirmDialog
      title={`Move ${count} to the ${TRASH_NAME}?`}
      confirmLabel={`Move to the ${TRASH_NAME}`}
      onConfirm={onConfirm}
      onClose={onClose}
    >
      <p>
        These move to the {TRASH_NAME} and free {formatBytes(review.totalBytes)}. Nothing else in
        the projects changes.
      </p>
      <AffectedList
        label="Folders to move"
        wrap
        names={review.move.map((f) => `${f.project.name}/${f.path} (${formatBytes(f.bytes)})`)}
      />
      {review.stay.length > 0 ? (
        <>
          <p>These stay where they are:</p>
          <AffectedList
            label="Folders that stay"
            wrap
            names={review.stay.map((f) => `${f.project.name}/${f.path}: ${f.reason}`)}
          />
        </>
      ) : null}
      <p className="text-muted-foreground">
        You can restore them from the {TRASH_NAME}. Building a project also creates its build
        folders again.
      </p>
    </ConfirmDialog>
  );
}
