import { useMutation } from "@tanstack/react-query";
import { useId, useState, type SyntheticEvent } from "react";
import { AffectedList } from "@/components/common/AffectedList";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { normalizeFolder, projectNameProblem, showCommand } from "@/core/projects/newProject";
import type { ScanRoot } from "@/core/types";
import type { WorkspaceWithCount } from "@/db/workspaces";
import {
  planProject,
  type NewProject,
  type ProjectPlan,
  type ProjectTemplate,
} from "@/lib/ipc/scaffold";

export interface NewProjectFields extends NewProject {
  workspaceId: string;
}

export interface NewProjectFormProps {
  templates: readonly ProjectTemplate[];
  roots: readonly ScanRoot[];
  workspaces: readonly WorkspaceWithCount[];
  initial: NewProjectFields;
  /** After the user confirmed exactly this project. */
  onCreate: (project: NewProject, fields: NewProjectFields) => void;
}

/** Nothing is created before the plan from Rust is confirmed. */
export function NewProjectForm(props: NewProjectFormProps) {
  const { templates, roots, workspaces, initial, onCreate } = props;
  const id = useId();
  const [fields, setFields] = useState(initial);
  const [touched, setTouched] = useState(initial.name !== "");
  const [confirming, setConfirming] = useState<{ project: NewProject; plan: ProjectPlan } | null>(
    null,
  );
  const plan = useMutation({ mutationFn: planProject });

  const problem = projectNameProblem(fields.name);
  const template = templates.find((item) => item.id === fields.template);
  const canContinue = problem === null && template !== undefined && !plan.isPending;

  const change = (next: Partial<NewProjectFields>) => {
    setFields({ ...fields, ...next });
    plan.reset();
  };
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    setTouched(true);
    if (!canContinue) return;
    const project: NewProject = {
      template: fields.template,
      rootId: fields.rootId,
      folder: normalizeFolder(fields.folder),
      name: fields.name,
    };
    plan.mutate(project, {
      onSuccess: (found) => {
        setConfirming({ project, plan: found });
      },
    });
  };

  return (
    <form onSubmit={submit} className="flex max-w-2xl flex-col gap-4 p-4">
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
          value={fields.name}
          disabled={plan.isPending}
          aria-invalid={touched && problem !== null}
          aria-describedby={`${id}-name-hint`}
          onChange={(event) => {
            setTouched(true);
            change({ name: event.target.value });
          }}
        />
        <p
          id={`${id}-name-hint`}
          role="status"
          className={
            touched && problem !== null
              ? "text-caption text-destructive"
              : "text-caption text-muted-foreground"
          }
        >
          {touched && problem !== null ? problem : "Also the name of the project's new folder."}
        </p>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
        <Choice
          id={`${id}-root`}
          label="Scan root"
          value={fields.rootId}
          disabled={plan.isPending}
          options={roots.map((root) => ({ value: root.id, label: root.path }))}
          onChange={(rootId) => {
            change({ rootId });
          }}
        />
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor={`${id}-folder`} className="text-small font-medium">
            Folder in it (optional)
          </label>
          <Input
            id={`${id}-folder`}
            className="font-mono"
            autoComplete="off"
            spellCheck={false}
            placeholder="apps/web"
            value={fields.folder}
            disabled={plan.isPending}
            aria-describedby={`${id}-folder-hint`}
            onChange={(event) => {
              change({ folder: event.target.value });
            }}
          />
          <p id={`${id}-folder-hint`} className="text-caption text-muted-foreground">
            This folder has to exist already.
          </p>
        </div>
        <Choice
          id={`${id}-workspace`}
          label="Workspace"
          value={fields.workspaceId}
          disabled={plan.isPending}
          options={workspaces.map(({ id: value, name }) => ({ value, label: name }))}
          onChange={(workspaceId) => {
            change({ workspaceId });
          }}
        />
      </div>

      <fieldset className="flex min-w-0 flex-col gap-1" disabled={plan.isPending}>
        <legend className="mb-1 text-small font-medium">Template</legend>
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2">
          {templates.map(({ id: value, label, description }) => (
            <label
              key={value}
              className="flex cursor-pointer items-start gap-2 rounded-md border p-2 hover:bg-muted/60 has-checked:border-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring"
            >
              <input
                type="radio"
                name={`${id}-template`}
                className="mt-0.5 accent-primary outline-none"
                checked={fields.template === value}
                // Without the description, which would be read twice.
                aria-labelledby={`${id}-${value}-label`}
                aria-describedby={`${id}-${value}`}
                onChange={() => {
                  change({ template: value });
                }}
              />
              <span className="flex min-w-0 flex-col">
                <span id={`${id}-${value}-label`} className="text-body">
                  {label}
                </span>
                <span id={`${id}-${value}`} className="text-caption text-muted-foreground">
                  {description}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {plan.isError ? (
        <div role="alert" className="text-small wrap-anywhere text-destructive">
          <p>{plan.error.message}</p>
          {"detail" in plan.error && typeof plan.error.detail === "string" ? (
            <p className="font-mono text-caption">{plan.error.detail}</p>
          ) : null}
        </div>
      ) : null}
      <div>
        <Button type="submit" aria-disabled={!canContinue}>
          {plan.isPending ? "Checking…" : "Continue…"}
        </Button>
      </div>

      {confirming && template ? (
        <ConfirmDialog
          title={`Create ${confirming.project.name}?`}
          confirmLabel="Create"
          variant="default"
          onConfirm={() => {
            onCreate(confirming.project, fields);
          }}
          onClose={() => {
            setConfirming(null);
          }}
        >
          <p>{template.label}, in this new folder:</p>
          <AffectedList label="New folder" names={[confirming.plan.path]} wrap />
          <p>DevLab runs this tool (version {confirming.plan.version}) in a private folder:</p>
          <AffectedList label="Command" names={[showCommand(confirming.plan.command)]} wrap />
          <p>
            Then it copies the new project into place. Nothing is replaced, and the project&apos;s
            dependencies aren&apos;t installed.
          </p>
        </ConfirmDialog>
      ) : null}
    </form>
  );
}

interface ChoiceProps {
  id: string;
  label: string;
  value: string;
  disabled: boolean;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
}

function Choice({ id, label, value, disabled, options, onChange }: ChoiceProps) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-small font-medium">
        {label}
      </label>
      <Select value={value} disabled={disabled} onValueChange={onChange}>
        <SelectTrigger id={id} size="sm" className="w-full min-w-0">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
