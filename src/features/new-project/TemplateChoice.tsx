import type { ProjectTemplate } from "@/lib/ipc/scaffold";

export interface TemplateChoiceProps {
  id: string;
  templates: readonly ProjectTemplate[];
  value: string;
  disabled: boolean;
  onChange: (template: string) => void;
}

/** Every template, as radio buttons with a description. */
export function TemplateChoice(props: TemplateChoiceProps) {
  const { id, templates, value, disabled, onChange } = props;
  return (
    <fieldset className="flex min-w-0 flex-col gap-1" disabled={disabled}>
      <legend className="mb-1 text-small font-medium">Template</legend>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2">
        {templates.map((template) => (
          <label
            key={template.id}
            className="flex cursor-pointer items-start gap-2 rounded-md border p-2 hover:bg-muted/60 has-checked:border-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring"
          >
            <input
              type="radio"
              name={`${id}-template`}
              className="mt-0.5 accent-primary outline-none"
              checked={template.id === value}
              // Without the description, which would be read twice.
              aria-labelledby={`${id}-${template.id}-label`}
              aria-describedby={`${id}-${template.id}`}
              onChange={() => {
                onChange(template.id);
              }}
            />
            <span className="flex min-w-0 flex-col">
              <span id={`${id}-${template.id}-label`} className="text-body">
                {template.label}
              </span>
              <span id={`${id}-${template.id}`} className="text-caption text-muted-foreground">
                {template.description}
              </span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
