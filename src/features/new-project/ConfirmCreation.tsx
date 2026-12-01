import { AffectedList } from "@/components/common/AffectedList";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { showCommand } from "@/core/projects/newProject";
import type { NewProject, ProjectPlan, ProjectTemplate } from "@/lib/ipc/scaffold";

export interface ConfirmCreationProps {
  project: NewProject;
  template: ProjectTemplate;
  plan: ProjectPlan;
  /** What is shown afterwards, before it's applied. Null if nothing was chosen. */
  fromLibrary: string | null;
  /** The user wants a repository. */
  git: boolean;
  /** The editor to open it in, or null. */
  editor: string | null;
  onConfirm: () => void;
  onClose: () => void;
}

const GIT_TEXT = {
  available:
    "DevLab also creates a Git repository in it, without hooks, and shows the first commit. Nothing is committed before you confirm it there.",
  inRepository:
    "The folder is already in a Git repository, so DevLab doesn't create another one or commit anything.",
  missing: "Git wasn't found, so DevLab doesn't create a Git repository.",
};

/** Everything that runs and is written. Rust asks again before a download. */
export function ConfirmCreation(props: ConfirmCreationProps) {
  const { project, template, plan, fromLibrary, git, editor, onConfirm, onClose } = props;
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
      {plan.adds.length > 0 ? (
        <p>
          DevLab also adds <span className="font-mono">{plan.adds.join(", ")}</span>, except the
          ones that the tool creates.
        </p>
      ) : null}
      {fromLibrary !== null ? (
        <p>
          Afterwards, DevLab shows every file from “{fromLibrary}”. Nothing from the library is
          written before you confirm it there.
        </p>
      ) : null}
      {git ? <p>{GIT_TEXT[plan.git]}</p> : null}
      {editor !== null ? <p>At the end, the project opens in {editor}.</p> : null}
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
