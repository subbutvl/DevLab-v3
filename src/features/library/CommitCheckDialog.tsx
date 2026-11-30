import { AffectedList } from "@/components/common/AffectedList";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import type { CommitCheck } from "@/core/library/commitCheck";
import { pluralize } from "@/lib/utils/format";

export interface CommitCheckDialogProps {
  check: CommitCheck;
  onAnswer: (confirmed: boolean) => void;
}

/** Asks before possible secrets, or files that weren't checked, are committed. */
export function CommitCheckDialog({ check, onAnswer }: CommitCheckDialogProps) {
  const { findings, unchecked } = check;
  const found = findings.length > 0;
  return (
    <ConfirmDialog
      title={
        found
          ? `Commit ${pluralize(findings.length, "possible secret")}?`
          : "Commit without a full check?"
      }
      confirmLabel={found ? "None is a secret, commit" : "Commit anyway"}
      variant={found ? "destructive" : "default"}
      onConfirm={() => {
        onAnswer(true);
      }}
      onClose={() => {
        onAnswer(false);
      }}
    >
      {found ? (
        <>
          <p>
            The library may be shared, and a secret stays in its history even if you remove it
            later.
          </p>
          <AffectedList
            label="Possible secrets"
            wrap
            names={findings.map(({ path, line, kind, hint }) =>
              path === null
                ? `Commit message: ${kind} ${hint}`
                : `${path}, line ${String(line)}: ${kind} ${hint}`,
            )}
          />
        </>
      ) : null}
      {unchecked.length > 0 ? (
        <>
          <p>
            These weren&apos;t fully checked for secrets. They may be too large, or not be text.
          </p>
          <AffectedList label="Not fully checked" names={unchecked} wrap />
        </>
      ) : null}
    </ConfirmDialog>
  );
}
