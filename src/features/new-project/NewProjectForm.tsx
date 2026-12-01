import { useMutation } from "@tanstack/react-query";
import { useId, useState, type SyntheticEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { basicsFor, basicsProblem, type BasicFields as Basics } from "@/core/projects/basics";
import { normalizeFolder, projectNameProblem, styleFor } from "@/core/projects/newProject";
import type { ScanRoot } from "@/core/types";
import type { WorkspaceWithCount } from "@/db/workspaces";
import { useNewProjectLibrary, type LibraryChoices } from "@/features/library";
import {
  planProject,
  type NewProject,
  type ProjectPlan,
  type ProjectTemplate,
} from "@/lib/ipc/scaffold";
import { AfterwardsFields } from "./AfterwardsFields";
import { BasicFields } from "./BasicFields";
import { Choice } from "./Choice";
import { ConfirmCreation } from "./ConfirmCreation";
import { LibraryFields } from "./LibraryFields";
import { LocationFields } from "./LocationFields";
import type { Afterwards } from "./NewProjectSteps";
import { TemplateChoice } from "./TemplateChoice";

export interface NewProjectFields extends Omit<NewProject, "basics"> {
  workspaceId: string;
  basics: Basics;
  library: LibraryChoices;
  git: boolean;
  openEditor: boolean;
}

/** Exactly what the user confirms. */
interface Confirming {
  project: NewProject;
  plan: ProjectPlan;
  afterwards: Afterwards;
}

export interface NewProjectFormProps {
  templates: readonly ProjectTemplate[];
  roots: readonly ScanRoot[];
  workspaces: readonly WorkspaceWithCount[];
  initial: NewProjectFields;
  /** The editor that opens projects, or null if none was found. */
  editor: string | null;
  /** After the user confirmed exactly this. */
  onCreate: (project: NewProject, afterwards: Afterwards, fields: NewProjectFields) => void;
}

/** Nothing is created before the plan from Rust is confirmed. */
export function NewProjectForm(props: NewProjectFormProps) {
  const { templates, roots, workspaces, initial, editor, onCreate } = props;
  const id = useId();
  const [fields, setFields] = useState(initial);
  const [touched, setTouched] = useState(initial.name !== "");
  const [confirming, setConfirming] = useState<Confirming | null>(null);
  const plan = useMutation({ mutationFn: planProject });

  const problem = projectNameProblem(fields.name);
  const template = templates.find((item) => item.id === fields.template);
  // Kept when another template is chosen, if that has it too.
  const style = styleFor(template?.styles ?? [], fields.style);
  const available = template?.basics ?? [];
  const basics = basicsFor(fields.basics, available, new Date().getFullYear());
  const library = useNewProjectLibrary(fields.library);
  const problems = [problem, basicsProblem(basics), library.problem];
  const canContinue =
    problems.every((item) => item === null) && template !== undefined && !plan.isPending;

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
      style,
      rootId: fields.rootId,
      folder: normalizeFolder(fields.folder),
      name: fields.name,
      basics,
    };
    const { source } = library;
    plan.mutate(project, {
      onSuccess: (found) => {
        const afterwards: Afterwards = {
          source,
          git: fields.git && found.git === "available",
          openEditor: fields.openEditor && editor !== null,
        };
        setConfirming({ project, plan: found, afterwards });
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

      <LocationFields
        id={id}
        value={fields}
        roots={roots}
        workspaces={workspaces}
        disabled={plan.isPending}
        onChange={change}
      />

      <TemplateChoice
        id={id}
        templates={templates}
        value={fields.template}
        disabled={plan.isPending}
        onChange={(next) => {
          change({ template: next });
        }}
      />

      {template && style !== null ? (
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
          <Choice
            id={`${id}-style`}
            label="CSS framework"
            value={style}
            disabled={plan.isPending}
            options={template.styles.map(({ id: value, label }) => ({ value, label }))}
            onChange={(next) => {
              change({ style: next });
            }}
          />
        </div>
      ) : null}

      {available.length > 0 ? (
        <BasicFields
          id={id}
          fields={fields.basics}
          available={available}
          problem={touched ? basicsProblem(basics) : null}
          disabled={plan.isPending}
          onChange={(next) => {
            change({ basics: next });
          }}
        />
      ) : null}
      <LibraryFields
        id={id}
        library={library}
        choices={fields.library}
        disabled={plan.isPending}
        onChange={(next) => {
          change({ library: next });
        }}
      />

      <AfterwardsFields
        id={id}
        git={fields.git}
        openEditor={fields.openEditor}
        editor={editor}
        disabled={plan.isPending}
        onChange={change}
      />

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
        <ConfirmCreation
          project={confirming.project}
          template={template}
          plan={confirming.plan}
          fromLibrary={confirming.afterwards.source?.kit.name ?? null}
          git={fields.git}
          editor={confirming.afterwards.openEditor ? editor : null}
          onConfirm={() => {
            onCreate(confirming.project, confirming.afterwards, fields);
          }}
          onClose={() => {
            setConfirming(null);
          }}
        />
      ) : null}
    </form>
  );
}
