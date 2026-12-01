import { Button } from "@/components/ui/button";
import {
  NO_LIBRARY_CHOICES,
  type LibraryChoices,
  type NewProjectLibrary,
} from "@/features/library";
import { Choice } from "./Choice";

/** Not a slug or an id, so it's never taken for one. */
const NONE_VALUE = "/none";

export interface LibraryFieldsProps {
  id: string;
  library: NewProjectLibrary;
  choices: LibraryChoices;
  disabled: boolean;
  onChange: (choices: LibraryChoices) => void;
}

/** A kit, a design system and a spec template. They are only applied after a preview. */
export function LibraryFields({ id, library, choices, disabled, onChange }: LibraryFieldsProps) {
  const fields = [
    ["kit", "AI kit", library.kits],
    ["designSystem", "Design system", library.designSystems],
    ["specTemplate", "Spec template", library.specTemplates],
  ] as const;

  return (
    <fieldset className="flex min-w-0 flex-col gap-2" disabled={disabled}>
      <legend className="mb-1 text-small font-medium">From your library (optional)</legend>
      {library.status === "ready" ? (
        <>
          <div className="grid grid-cols-[repeat(3,minmax(0,1fr))] gap-3">
            {fields.map(([key, label, options]) => {
              const value = choices[key];
              // Still shown, with a problem below, if it was removed from the library.
              const missing = value !== null && !options.some((option) => option.value === value);
              return (
                <Choice
                  key={key}
                  id={`${id}-${key}`}
                  label={label}
                  value={value ?? NONE_VALUE}
                  disabled={disabled || (options.length === 0 && value === null)}
                  options={[
                    { value: NONE_VALUE, label: options.length === 0 ? "None in it" : "None" },
                    ...options,
                    ...(missing ? [{ value, label: `${value} (missing)` }] : []),
                  ]}
                  onChange={(next) => {
                    onChange({ ...choices, [key]: next === NONE_VALUE ? null : next });
                  }}
                />
              );
            })}
          </div>
          <p className="text-caption text-muted-foreground">
            After the project is created, DevLab shows every file before it writes any of these.
          </p>
        </>
      ) : (
        <p className="text-caption text-muted-foreground">
          {library.status === "loading"
            ? "Reading the library…"
            : library.status === "none"
              ? "You don't have a library yet. You can set one up on the Library page."
              : "The library can't be read. The Library page says why."}
        </p>
      )}
      <p role="status" className="text-caption wrap-anywhere text-destructive">
        {library.problem ?? ""}
      </p>
      {library.problem !== null && library.status !== "ready" ? (
        <div>
          <Button
            type="button" // it's in a form
            variant="outline"
            size="sm"
            onClick={() => {
              onChange(NO_LIBRARY_CHOICES);
            }}
          >
            Use nothing from the library
          </Button>
        </div>
      ) : null}
    </fieldset>
  );
}
