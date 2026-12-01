import { Input } from "@/components/ui/input";

export interface NameFieldProps {
  id: string;
  value: string;
  /** Null if the name is fine, or nothing was typed yet. */
  problem: string | null;
  disabled: boolean;
  onChange: (name: string) => void;
}

export function NameField({ id, value, problem, disabled, onChange }: NameFieldProps) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={`${id}-name`} className="text-small font-medium">
        Name
      </label>
      <Input
        id={`${id}-name`}
        className="font-mono"
        autoFocus
        autoComplete="off"
        spellCheck={false}
        placeholder="my-app"
        value={value}
        disabled={disabled}
        aria-invalid={problem !== null}
        aria-describedby={`${id}-name-hint`}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
      <p
        id={`${id}-name-hint`}
        role="status"
        className={
          problem === null ? "text-caption text-muted-foreground" : "text-caption text-destructive"
        }
      >
        {problem ?? "Also the name of the project's new folder."}
      </p>
    </div>
  );
}
