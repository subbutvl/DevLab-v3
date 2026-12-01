import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  BASIC_FILES,
  LICENSES,
  type BasicFields as Fields,
  type BasicFile,
} from "@/core/projects/basics";
import { Choice } from "./Choice";

const CHECKBOXES = [
  ["readme", "README.md"],
  ["gitignore", ".gitignore"],
  ["editorconfig", ".editorconfig"],
] as const;

export interface BasicFieldsProps {
  id: string;
  fields: Fields;
  /** The files that the template's tool doesn't create. */
  available: readonly BasicFile[];
  problem: string | null;
  disabled: boolean;
  onChange: (fields: Fields) => void;
}

/** Files that DevLab adds. One from the template's tool is never replaced. */
export function BasicFields(props: BasicFieldsProps) {
  const { id, fields, available, problem, disabled, onChange } = props;
  const change = (next: Partial<Fields>) => {
    onChange({ ...fields, ...next });
  };
  const shown = CHECKBOXES.filter(([file]) => available.includes(file));
  const hasReadme = available.includes("readme") && fields.readme;
  const hasLicense = available.includes("license");

  return (
    <fieldset className="flex min-w-0 flex-col gap-2" disabled={disabled}>
      <legend className="mb-1 text-small font-medium">Basic files</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {shown.map(([file, label]) => (
          <div key={file} className="flex items-center gap-2">
            <Checkbox
              id={`${id}-${file}`}
              checked={fields[file]}
              onCheckedChange={(checked) => {
                change({ [file]: checked === true });
              }}
            />
            <label htmlFor={`${id}-${file}`} className="font-mono text-small">
              {label}
            </label>
          </div>
        ))}
      </div>
      {hasReadme ? (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-description`} className="text-small font-medium">
            Description in the README (optional)
          </label>
          <Input
            id={`${id}-description`}
            autoComplete="off"
            value={fields.description}
            onChange={(event) => {
              change({ description: event.target.value });
            }}
          />
        </div>
      ) : null}
      {hasLicense ? (
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
          <Choice
            id={`${id}-license`}
            label="License"
            value={fields.license}
            disabled={disabled}
            options={LICENSES.map(({ id: value, label }) => ({ value, label }))}
            onChange={(next) => {
              const license = LICENSES.find((item) => item.id === next);
              if (license) change({ license: license.id });
            }}
          />
          {fields.license === "mit" ? (
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor={`${id}-holder`} className="text-small font-medium">
                Name in the license
              </label>
              <Input
                id={`${id}-holder`}
                autoComplete="off"
                value={fields.holder}
                aria-describedby={`${id}-basics-problem`}
                onChange={(event) => {
                  change({ holder: event.target.value });
                }}
              />
            </div>
          ) : null}
        </div>
      ) : null}
      {available.length < BASIC_FILES.length ? (
        <p className="text-caption text-muted-foreground">
          The template&apos;s own tool creates the others.
        </p>
      ) : null}
      <p
        id={`${id}-basics-problem`}
        role="status"
        className="text-caption wrap-anywhere text-destructive"
      >
        {problem ?? ""}
      </p>
    </fieldset>
  );
}
