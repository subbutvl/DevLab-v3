import { AffectedList } from "@/components/common/AffectedList";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import type { Project } from "@/core/types";
import type { ArchivePlan } from "@/lib/ipc/archive";
import { formatBytes, pluralize } from "@/lib/utils/format";
import { TRASH_NAME } from "@/lib/utils/platform";

export interface ArchiveConfirmProps {
  project: Project;
  plan: ArchivePlan;
  onConfirm: () => void;
  onClose: () => void;
}

/** Exactly what moving or zipping does, before anything moves (SPEC-phase-7.md §8). */
export function ArchiveConfirm({ project, plan, onConfirm, onClose }: ArchiveConfirmProps) {
  const size = `${pluralize(plan.files, "file")}, ${formatBytes(plan.bytes)}`;
  const zip = plan.kind === "zip";
  return (
    <ConfirmDialog
      title={zip ? `Zip ${project.name} and move it?` : `Move ${project.name}?`}
      confirmLabel={zip ? "Zip and move" : "Move"}
      onConfirm={onConfirm}
      onClose={onClose}
    >
      <p>{zip ? "The zip will be:" : "The folder moves to:"}</p>
      <AffectedList label="Destination" names={[plan.destination]} wrap />
      <p>
        {zip ? "It will hold" : "It holds"} {size}. From:
      </p>
      <AffectedList label="Project folder" names={[project.path]} wrap />
      {zip && plan.leftOut.length > 0 ? (
        <>
          <p>Left out, because building the project creates them again:</p>
          <AffectedList label="Left out" names={plan.leftOut} />
        </>
      ) : null}
      {zip ? (
        <p>
          DevLab checks the zip first. Then the project folder moves to the {TRASH_NAME}, so you can
          restore it until it's emptied. If the check fails, nothing else changes.
        </p>
      ) : (
        <p>
          Nothing is copied or deleted. Programs that have files of it open can stop it, and then it
          stays where it is.
        </p>
      )}
      <p>DevLab marks it as archived afterwards.</p>
    </ConfirmDialog>
  );
}
