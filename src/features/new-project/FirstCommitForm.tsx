import { useId, useState } from "react";
import { toast } from "sonner";
import { AffectedList } from "@/components/common/AffectedList";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { RepoChanges } from "@/core/git/changes";
import { FIRST_SUBJECT, firstCommit } from "@/core/git/firstCommit";
import type { Project } from "@/core/types";
import { CommitCheckDialog, useCommitCheck } from "@/features/library";
import { pluralize } from "@/lib/utils/format";
import { useFirstCommit } from "./useFirstCommit";

const RESULTS = {
  notTrusted: "Nothing was staged or committed, because the repository isn't trusted.",
  declined: "Nothing was committed. The files are staged.",
};

export interface FirstCommitFormProps {
  project: Project;
  changes: RepoChanges;
  /** The list may be about to change. */
  reading: boolean;
  onRefresh: () => void;
  onDone: () => void;
}

/** Every file of the first commit, its message and its author, before anything is staged. */
export function FirstCommitForm(props: FirstCommitFormProps) {
  const { project, changes, reading, onRefresh, onDone } = props;
  const id = useId();
  const [subject, setSubject] = useState(FIRST_SUBJECT);
  const { check, question, answer } = useCommitCheck(project.path);
  const commit = useFirstCommit(project.path);
  const shown = firstCommit(changes);
  const busy = commit.isPending || reading;
  const canCommit = shown.problem === null && subject.trim() !== "" && !busy;
  const { data: result, error } = commit;
  const detail = error && "detail" in error && typeof error.detail === "string" ? error.detail : "";

  const submit = () => {
    if (!canCommit) return;
    commit.mutate(
      { shown, subject, check },
      {
        onSuccess: (outcome) => {
          if (outcome.kind !== "committed") return;
          toast.success(`Committed ${outcome.hash}`);
          onDone();
        },
      },
    );
  };

  return (
    <form
      aria-labelledby={`${id}-title`}
      className="flex max-w-2xl flex-col gap-3 p-4"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div>
        <h2 id={`${id}-title`} className="text-title">
          First commit of {project.name}
        </h2>
        <p className="text-small text-muted-foreground">
          The Git repository is ready. The commit has exactly these{" "}
          {pluralize(shown.paths.length, "file")}
          {changes.branch === null ? "" : `, on the branch ${changes.branch}`}. If DevLab
          doesn&apos;t know the repository yet, it asks if you trust it before anything is staged.
        </p>
      </div>
      {shown.paths.length > 0 ? (
        <AffectedList label="Files in the first commit" names={shown.paths} wrap />
      ) : null}
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-subject`} className="text-small font-medium">
          Commit message
        </label>
        <Input
          id={`${id}-subject`}
          autoComplete="off"
          maxLength={500}
          value={subject}
          readOnly={commit.isPending}
          onChange={(event) => {
            setSubject(event.target.value);
          }}
        />
        {changes.identity === null ? null : (
          <p className="text-caption wrap-anywhere text-muted-foreground">As {changes.identity}</p>
        )}
      </div>
      {shown.problem === null ? null : (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-small wrap-anywhere text-destructive">{shown.problem}</p>
          <Button type="button" variant="outline" size="sm" onClick={onRefresh}>
            Check again
          </Button>
        </div>
      )}
      <p role="status" className="text-small wrap-anywhere text-muted-foreground">
        {commit.isPending
          ? "Committing…"
          : result && result.kind !== "committed"
            ? RESULTS[result.kind]
            : ""}
      </p>
      {error ? (
        <div role="alert" className="text-small wrap-anywhere text-destructive">
          <p>{error.message}</p>
          {detail === "" ? null : (
            <pre className="max-h-40 overflow-y-auto font-mono text-caption whitespace-pre-wrap">
              {detail}
            </pre>
          )}
        </div>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" aria-disabled={!canCommit}>
          Commit…
        </Button>
        <Button type="button" variant="outline" disabled={commit.isPending} onClick={onDone}>
          Open the project without a commit
        </Button>
      </div>
      {question ? <CommitCheckDialog check={question} onAnswer={answer} /> : null}
    </form>
  );
}
