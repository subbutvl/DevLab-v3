import { AffectedList } from "@/components/common/AffectedList";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { showCommand } from "@/core/projects/newProject";
import type { NewProject, ProjectPlan, ProjectTemplate } from "@/lib/ipc/scaffold";

export interface ConfirmCreationProps {
  project: NewProject;
  template: ProjectTemplate;
  plan: ProjectPlan;
  onConfirm: () => void;
  onClose: () => void;
}

/** Everything that runs and is written. Rust asks again before a download. */
export function ConfirmCreation(props: ConfirmCreationProps) {
  const { project, template, plan, onConfirm, onClose } = props;
  const style = template.styles.find((item) => item.id === project.style);
  const { download } = plan;

  return (
    <ConfirmDialog
      title={`Create ${project.name}?`}
      confirmLabel={download ? "Create…" : "Create"}
      variant="default"
      onConfirm={onConfirm}
      onClose={onClose}
    >
      <p>{style ? `${template.label}, ${style.label}` : template.label}, in this new folder:</p>
      <AffectedList label="New folder" names={[plan.path]} wrap />
      <p>
        DevLab uses {plan.tool}, and runs {plan.commands.length === 1 ? "this" : "these, in order"}:
      </p>
      <AffectedList label="Commands" names={plan.commands.map(showCommand)} wrap />
      {download ? (
        <p>
          The first one downloads {download.name}
          {download.packages === 1
            ? " (1 package)"
            : ` (up to ${String(download.packages)} packages)`}
          . DevLab asks again in a separate window before it downloads anything.
        </p>
      ) : null}
      <p>
        The tool works in a private folder. Then DevLab copies the new project into place. Nothing
        is replaced, and the project&apos;s dependencies aren&apos;t installed.
      </p>
      {plan.changes.length > 0 ? (
        <>
          <p>Before it&apos;s copied, DevLab changes these files in it, to add {style?.label}:</p>
          {/* Last, so that moving the focus here scrolls to the end. */}
          <AffectedList label="Changed files" names={plan.changes} wrap />
        </>
      ) : null}
    </ConfirmDialog>
  );
}
