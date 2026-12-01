import { Checkbox } from "@/components/ui/checkbox";

export interface AfterwardsFieldsProps {
  id: string;
  git: boolean;
  openEditor: boolean;
  /** The editor that opens projects, or null if none was found. */
  editor: string | null;
  disabled: boolean;
  onChange: (next: { git?: boolean; openEditor?: boolean }) => void;
}

/** What happens after the project was created. */
export function AfterwardsFields(props: AfterwardsFieldsProps) {
  const { id, git, openEditor, editor, disabled, onChange } = props;
  return (
    <fieldset className="flex min-w-0 flex-col gap-2" disabled={disabled}>
      <legend className="mb-1 text-small font-medium">Afterwards</legend>
      <div className="flex items-center gap-2">
        <Checkbox
          id={`${id}-git`}
          checked={git}
          aria-describedby={`${id}-git-hint`}
          onCheckedChange={(checked) => {
            onChange({ git: checked === true });
          }}
        />
        <label htmlFor={`${id}-git`} className="text-small">
          Create a Git repository
        </label>
      </div>
      <p id={`${id}-git-hint`} className="text-caption text-muted-foreground">
        DevLab shows the first commit before anything is committed. You can also skip it.
      </p>
      {editor === null ? null : (
        <div className="flex items-center gap-2">
          <Checkbox
            id={`${id}-editor`}
            checked={openEditor}
            onCheckedChange={(checked) => {
              onChange({ openEditor: checked === true });
            }}
          />
          <label htmlFor={`${id}-editor`} className="text-small">
            Open it in {editor}
          </label>
        </div>
      )}
    </fieldset>
  );
}
