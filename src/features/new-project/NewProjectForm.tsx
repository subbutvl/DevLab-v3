import { useMutation } from "@tanstack/react-query";
import { Eye, LayoutGrid } from "lucide-react";
import { useId, useState, type SyntheticEvent } from "react";
import { SegmentedControl } from "@/components/common/SegmentedControl";
import { Button } from "@/components/ui/button";
import {
  basicsFor,
  basicsProblem,
  chosenFiles,
  type BasicFields as Basics,
} from "@/core/projects/basics";
import { normalizeFolder, projectNameProblem } from "@/core/projects/newProject";
import { notesFor } from "@/core/stack/notes";
import { findSet } from "@/core/stack/preview";
import { selectionProblems, toggleChoice } from "@/core/stack/selection";
import type { ScanRoot } from "@/core/types";
import type { WorkspaceWithCount } from "@/db/workspaces";
import { useNewProjectLibrary, type LibraryChoices } from "@/features/library";
import {
  planProject,
  type NewProject,
  type ProjectCatalog,
  type ProjectPlan,
} from "@/lib/ipc/scaffold";
import { AfterwardsFields } from "./AfterwardsFields";
import { BasicFields } from "./BasicFields";
import { ConfirmCreation } from "./ConfirmCreation";
import { LibraryFields } from "./LibraryFields";
import { LocationFields } from "./LocationFields";
import { NameField } from "./NameField";
import type { Afterwards } from "./NewProjectSteps";
import { StackChoices } from "./StackChoices";
import { StackNotes } from "./StackNotes";
import { StackPreview } from "./StackPreview";
import { StackSummary } from "./StackSummary";

export interface NewProjectFields extends Omit<NewProject, "basics"> {
  workspaceId: string;
  basics: Basics;
  library: LibraryChoices;
  git: boolean;
  openEditor: boolean;
}

const UNTESTED = "This combination wasn't tested, so DevLab can't create it.";

/** Exactly what the user confirms. */
interface Confirming {
  project: NewProject;
  plan: ProjectPlan;
  afterwards: Afterwards;
}

export interface NewProjectFormProps {
  catalog: ProjectCatalog;
  roots: readonly ScanRoot[];
  workspaces: readonly WorkspaceWithCount[];
  initial: NewProjectFields;
  /** The editor that opens projects, or null if none was found. */
  editor: string | null;
  /** After the user confirmed exactly this. */
  onCreate: (project: NewProject, afterwards: Afterwards, fields: NewProjectFields) => void;
}

/** The stack builder. Nothing is created before the plan from Rust is confirmed. */
export function NewProjectForm(props: NewProjectFormProps) {
  const { catalog, roots, workspaces, initial, editor, onCreate } = props;
  const id = useId();
  const [fields, setFields] = useState(initial);
  const [touched, setTouched] = useState(initial.name !== "");
  const [view, setView] = useState<"choices" | "preview">("choices");
  const [confirming, setConfirming] = useState<Confirming | null>(null);
  const plan = useMutation({ mutationFn: planProject });

  const { choices } = fields;
  const nameProblem = projectNameProblem(fields.name);
  const stackProblems = selectionProblems(catalog, choices);
  const set = stackProblems.length === 0 ? findSet(catalog.sets, choices) : null;
  // The rules alone aren't enough (ADR-0012 §4).
  const shownProblems =
    stackProblems.length === 0 && set === null
      ? [{ choice: null, category: null, reason: UNTESTED }]
      : stackProblems;
  const available = catalog.choices
    .filter((choice) => choices.includes(choice.id))
    .flatMap((choice) => choice.basics);
  const notes = notesFor(catalog.notes, choices);
  const basics = basicsFor(fields.basics, available, new Date().getFullYear());
  const library = useNewProjectLibrary(fields.library);
  const problems = [nameProblem, basicsProblem(basics), library.problem];
  const canContinue = set !== null && problems.every((item) => item === null) && !plan.isPending;

  const change = (next: Partial<NewProjectFields>) => {
    setFields({ ...fields, ...next });
    plan.reset();
  };
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    setTouched(true);
    if (!canContinue) return;
    const project: NewProject = {
      choices,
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
    <form
      onSubmit={submit}
      aria-label="New project"
      className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_300px]"
    >
      {/* "relative" in both columns, because check boxes and lists add hidden inputs to
          forms. Without it, they make the whole window scroll too. */}
      <div className="relative flex min-h-0 flex-col gap-5 overflow-y-auto p-4">
        <div>
          <SegmentedControl<"choices" | "preview">
            label="View"
            options={[
              { value: "choices", label: "Choose", icon: LayoutGrid },
              { value: "preview", label: "Preview", icon: Eye },
            ]}
            value={view}
            onChange={setView}
          />
        </div>
        {view === "preview" ? (
          <StackPreview
            set={set}
            name={nameProblem === null ? fields.name : "my-app"}
            adds={chosenFiles(basics)}
            notes={notes}
          />
        ) : (
          <>
            <StackChoices
              id={id}
              catalog={catalog}
              selected={choices}
              disabled={plan.isPending}
              onChange={(next) => {
                change({ choices: next });
              }}
            />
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
          </>
        )}
      </div>

      <aside aria-label="Your project" className="flex min-h-0 flex-col border-l">
        <div className="relative flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3">
          <NameField
            id={id}
            value={fields.name}
            problem={touched ? nameProblem : null}
            disabled={plan.isPending}
            onChange={(name) => {
              setTouched(true);
              change({ name });
            }}
          />
          <StackSummary
            catalog={catalog}
            selected={choices}
            problems={shownProblems}
            disabled={plan.isPending}
            canSave={set !== null}
            onRemove={(choice) => {
              change({ choices: toggleChoice(catalog, choices, choice) });
            }}
          />
          {view === "choices" ? <StackNotes notes={notes} /> : null}
          <LocationFields
            id={id}
            value={fields}
            roots={roots}
            workspaces={workspaces}
            disabled={plan.isPending}
            onChange={change}
          />
        </div>
        {/* Doesn't scroll, so it's always there. */}
        <div className="flex max-h-40 flex-col gap-2 overflow-y-auto border-t p-3">
          {plan.isError ? (
            <div role="alert" className="text-small wrap-anywhere text-destructive">
              <p>{plan.error.message}</p>
              {"detail" in plan.error && typeof plan.error.detail === "string" ? (
                <p className="font-mono text-caption">{plan.error.detail}</p>
              ) : null}
            </div>
          ) : null}
          <Button
            type="submit"
            aria-disabled={!canContinue}
            // Still focusable, so it doesn't lose the focus, but it looks disabled.
            className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
          >
            {plan.isPending ? "Checking…" : "Continue…"}
          </Button>
        </div>
      </aside>

      {confirming ? (
        <ConfirmCreation
          project={confirming.project}
          catalog={catalog}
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
