import { AffectedList } from "@/components/common/AffectedList";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { showCommand } from "@/core/projects/newProject";
import type { NewProject, ProjectCatalog, ProjectPlan } from "@/lib/ipc/scaffold";
import { StackNotes } from "./StackNotes";

export interface ConfirmCreationProps {
  project: NewProject;
  catalog: ProjectCatalog;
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
  const { project, catalog, plan, fromLibrary, git, editor, onConfirm, onClose } = props;
  const chosen = catalog.choices.filter(({ id }) => project.choices.includes(id));
  const { download } = plan;
  const copies = download !== null && !download.runs;

  return (
    <ConfirmDialog
      title={`Create ${project.name}?`}
      confirmLabel={download ? "Create…" : "Create"}
      variant="default"
      onConfirm={onConfirm}
      onClose={onClose}
    >
      <p>{chosen.map(({ label }) => label).join(", ")}, in this new folder:</p>
      <AffectedList label="New folder" names={[plan.path]} wrap />
      <StackNotes notes={plan.notes} />
      <p>
        DevLab uses {plan.tool}, and runs {plan.commands.length === 1 ? "this" : "these, in order"}:
      </p>
      <AffectedList label="Commands" names={plan.commands.map(showCommand)} wrap />
      {download ? (
        <p>
          {plan.commands.length === 1 ? "This" : "The first one"} downloads {download.name}
          {download.packages === 1
            ? " (1 package)"
            : ` (up to ${String(download.packages)} packages)`}
          . DevLab asks again in a separate window before it downloads anything.
        </p>
      ) : null}
      <p>
        {copies
          ? "It's a template. No code from it runs: DevLab copies its files to a private folder, and then into place."
          : "The tool works in a private folder. Then DevLab copies the new project into place."}{" "}
        Nothing is replaced, and the project&apos;s dependencies aren&apos;t installed.
      </p>
      {plan.creates.length > 0 ? (
        <>
          <p>For your choices, DevLab creates these files in it:</p>
          <AffectedList label="Created files" names={plan.creates} wrap />
        </>
      ) : null}
      {plan.adds.length > 0 ? (
        <p>
          DevLab also adds <span className="font-mono">{plan.adds.join(", ")}</span>, except the
          ones that the {copies ? "template has" : "tool creates"}.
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
          <p>
            Before it&apos;s copied into place, DevLab changes these files in it, for{" "}
            {copies ? "the project's name" : "your choices"}:
          </p>
          {/* Last, so that moving the focus here scrolls to the end. */}
          <AffectedList label="Changed files" names={plan.changes} wrap />
        </>
      ) : null}
    </ConfirmDialog>
  );
}
