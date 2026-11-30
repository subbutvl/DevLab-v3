import { Loader2, TriangleAlert, X } from "lucide-react";
import type { KeyboardEvent, ReactNode, SyntheticEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { commitProblem, type RepoChanges } from "@/core/git/changes";
import { AppError } from "@/lib/ipc/errors";
import { NO_MESSAGE, useCommitStore } from "@/lib/stores/commit";
import { pluralize } from "@/lib/utils/format";
import { useGitAction } from "./queries";

export interface CommitFormProps {
  project: { id: string; path: string };
  info: RepoChanges;
  onCommitted: () => void;
  /** Offered when a commit fails or isn't possible. */
  handOff: ReactNode;
}

/** Commits what is staged. The message stays until the commit worked. */
export function CommitForm({ project, info, onCommitted, handOff }: CommitFormProps) {
  const message = useCommitStore((state) => state.messages[project.id] ?? NO_MESSAGE);
  const setMessage = useCommitStore((state) => state.setMessage);
  const { mutation, busy } = useGitAction(project.path);
  const { subject, body } = message;

  const problem = commitProblem(info);
  const staged = info.changes.filter((change) => change.staged !== null).length;
  const canCommit = problem === null && subject.trim() !== "" && !busy;
  const { error } = mutation;

  const commit = () => {
    if (!canCommit) return;
    mutation
      .mutateAsync({ type: "commit", subject, body })
      .then((result) => {
        if (!result.done) return; // not trusted
        // What was typed in the meantime is for the next commit.
        const current = useCommitStore.getState().messages[project.id];
        if (current?.subject === subject && current.body === body) {
          setMessage(project.id, NO_MESSAGE);
        }
        toast.success(`Committed ${result.hash ?? ""}`, { description: subject });
        onCommitted();
      })
      .catch(() => undefined); // shown below
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    if (!event.repeat) commit();
  };

  return (
    <form
      aria-label="Commit"
      className="flex max-h-2/3 shrink-0 flex-col gap-2 overflow-y-auto border-t p-3"
      onKeyDown={onKeyDown}
      onSubmit={(event: SyntheticEvent) => {
        event.preventDefault();
        commit();
      }}
    >
      {error ? (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-md border border-destructive/40 p-2"
        >
          <p className="flex items-start gap-2 text-small">
            <TriangleAlert className="size-4 shrink-0 text-destructive" aria-hidden />
            <span className="flex-1">{error.message}</span>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              title="Close"
              aria-label="Close the error"
              onClick={() => {
                mutation.reset();
              }}
            >
              <X aria-hidden />
            </Button>
          </p>
          {error instanceof AppError && error.detail ? (
            <pre
              tabIndex={0}
              aria-label="Output"
              className="max-h-32 overflow-auto rounded bg-muted/40 p-2 font-mono text-caption whitespace-pre-wrap"
            >
              {error.detail}
            </pre>
          ) : null}
          {handOff}
        </div>
      ) : null}
      <Input
        aria-label="Commit message"
        placeholder="Commit message"
        maxLength={500}
        value={subject}
        onChange={(event) => {
          setMessage(project.id, { subject: event.target.value, body });
        }}
      />
      <textarea
        aria-label="Description (optional)"
        placeholder="Description (optional)"
        rows={2}
        className="w-full resize-y rounded-md border border-input bg-transparent px-2.5 py-1.5 text-small outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30"
        value={body}
        onChange={(event) => {
          setMessage(project.id, { subject, body: event.target.value });
        }}
      />
      <div className="text-caption text-muted-foreground" role="status">
        {problem ?? (
          <span className="block truncate" title={info.identity ?? undefined}>
            As {info.identity}
            {info.branch === null ? ". Not on a branch, so it can be hard to find later" : ""}
          </span>
        )}
      </div>
      {info.identity === null ? (
        <p className="text-caption text-muted-foreground">
          Set them up in a terminal with{" "}
          <code className="font-mono">git config --global user.name</code> and{" "}
          <code className="font-mono">user.email</code>.
        </p>
      ) : null}
      <Button type="submit" disabled={!canCommit} title="Commit (Ctrl/Cmd+Enter)">
        {mutation.isPending ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {mutation.isPending ? "Committing…" : `Commit ${pluralize(staged, "file")}`}
      </Button>
    </form>
  );
}
