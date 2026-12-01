import { AffectedList } from "@/components/common/AffectedList";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import type { ApplyMode, Preview } from "@/core/kits/apply";
import { MANIFEST_PATH } from "@/core/kits/manifest";
import { isReady, writeFor, type Choice } from "@/core/kits/plan";

export interface ApplyConfirmProps {
  projectName: string;
  preview: Preview;
  choices: readonly (Choice | null)[];
  mode: ApplyMode;
  isUpdate: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

/** Lists every file that is written. */
export function ApplyConfirm(props: ApplyConfirmProps) {
  const { projectName, preview, choices, mode, isUpdate, onConfirm, onClose } = props;
  const verb = isUpdate ? "update" : "apply";
  const created: string[] = [];
  const overwritten: string[] = [];
  const merged: string[] = [];
  let startsPrograms = false;
  for (const [index, file] of preview.files.entries()) {
    const choice = choices[index];
    if (!isReady(file) || !choice) continue;
    if (writeFor(file, choice) === null) continue;
    if (file.isMcp) startsPrograms = true;
    if (file.existing === null) created.push(file.path);
    else if (choice.type === "merge") merged.push(file.path);
    else overwritten.push(file.path);
  }
  const replaces = overwritten.length + merged.length > 0;
  // A copy only changes it if it replaces a tracked file.
  const changesManifest =
    mode === "track" ||
    (preview.manifest.kind === "valid" &&
      preview.manifest.manifest.files.some(({ targetPath }) =>
        [...created, ...overwritten, ...merged].some(
          (path) => path.toLowerCase() === targetPath.toLowerCase(),
        ),
      ));

  return (
    <ConfirmDialog
      title={`Write to ${projectName}?`}
      confirmLabel={replaces ? `Replace and ${verb}` : isUpdate ? "Update" : "Apply"}
      variant={replaces ? "destructive" : "default"}
      onConfirm={onConfirm}
      onClose={onClose}
    >
      {overwritten.length > 0 ? (
        <>
          <p>These are replaced. DevLab doesn&apos;t keep their old content:</p>
          <AffectedList label="Replaced" names={overwritten} wrap />
        </>
      ) : null}
      {merged.length > 0 ? (
        <>
          <p>These are replaced with what you merged:</p>
          <AffectedList label="Merged" names={merged} wrap />
        </>
      ) : null}
      {created.length > 0 ? (
        <>
          <p>These are new:</p>
          <AffectedList label="New" names={created} wrap />
        </>
      ) : null}
      {changesManifest ? (
        <p>
          DevLab also {preview.manifest.kind === "none" ? "creates" : "updates"}{" "}
          <code className="font-mono">{MANIFEST_PATH}</code>
          {mode === "track" ? ", with the name and address of your library." : "."}
        </p>
      ) : null}
      {startsPrograms ? (
        <p className="text-foreground">
          MCP settings can start programs when you use the project with an AI tool.
        </p>
      ) : null}
      <p>Nothing is committed.</p>
    </ConfirmDialog>
  );
}
