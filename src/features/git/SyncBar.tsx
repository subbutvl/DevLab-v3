import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  GitBranch,
  RefreshCw,
  RotateCcw,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { AffectedList } from "@/components/common/AffectedList";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import type { RepoChanges } from "@/core/git/changes";
import { branchLabel, syncState, type Branch, type PushTarget } from "@/core/git/refs";
import type { SyncRun } from "@/lib/stores/gitSync";
import { BranchDialog, type BranchChoice } from "./BranchDialog";
import { GitError } from "./GitError";
import { useRefs, useSync } from "./useSync";

export interface SyncBarProps {
  /** Chooses what is shown below. */
  views: ReactNode;
  projectPath: string;
  changes: RepoChanges;
  /** A git action is running. */
  busy: boolean;
  onRefresh: () => void;
  onChanged: () => void;
  handOff: ReactNode;
}

type Question =
  { type: "branches" } | { type: "push"; target: PushTarget } | { type: "switch"; branch: Branch };

/** The branch, how it compares with the remote, and fetch, pull and push. */
export function SyncBar(props: SyncBarProps) {
  const { views, projectPath, changes, busy, onRefresh, onChanged, handOff } = props;
  const query = useRefs(projectPath);
  const sync = useSync(projectPath, onChanged);
  const [question, setQuestion] = useState<Question | null>(null);
  const refs = query.data;
  const state = refs ? syncState(refs) : null;

  const close = () => {
    setQuestion(null);
  };
  const choose = (choice: BranchChoice) => {
    if (choice.type === "create") sync.start({ type: "create", name: choice.name });
    else if (changes.total > 0) setQuestion({ type: "switch", branch: choice.branch });
    else switchTo(choice.branch, false);
  };
  const switchTo = ({ reference, name }: Branch, confirmed: boolean) => {
    sync.start({ type: "switch", reference, name, confirmed });
  };
  const push = () => {
    if (!refs?.pushTo) return;
    const { branch, first } = refs.pushTo;
    if (first) setQuestion({ type: "push", target: refs.pushTo });
    else sync.start({ type: "push", branch, first });
  };

  const action = (
    label: string,
    Icon: LucideIcon,
    problem: string | null | undefined,
    onClick: () => void,
  ) => (
    <Button
      variant="outline"
      size="sm"
      disabled={busy || problem !== null}
      title={problem ?? undefined}
      onClick={onClick}
    >
      <Icon aria-hidden />
      {label}
    </Button>
  );

  return (
    <div className="flex shrink-0 flex-col border-b">
      <div className="flex min-h-11 items-center gap-2 px-3 py-1.5">
        {views}
        <Button
          variant="outline"
          size="sm"
          className="max-w-64 min-w-0 font-mono"
          disabled={busy || !refs || refs.operation !== null}
          title={refs?.current ?? undefined}
          aria-label={`Branch: ${changes.branch ?? "none"}`}
          aria-haspopup="dialog"
          onClick={() => {
            setQuestion({ type: "branches" });
          }}
        >
          <GitBranch aria-hidden />
          <span className="truncate">{changes.branch ?? "Not on a branch"}</span>
          <ChevronDown aria-hidden />
        </Button>
        {sync.run ? (
          <Running run={sync.run} onCancel={sync.cancel} />
        ) : (
          <>
            <p
              role="status"
              className="min-w-0 flex-1 truncate text-small text-muted-foreground"
              title={state?.summary}
            >
              {state?.summary}
            </p>
            {action("Fetch", RefreshCw, state?.fetch, () => {
              sync.start({ type: "fetch" });
            })}
            {action("Pull", ArrowDown, state?.pull, () => {
              if (refs?.current) sync.start({ type: "pull", branch: refs.current });
            })}
            {action("Push", ArrowUp, state?.push, push)}
          </>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          title="Refresh"
          aria-label="Refresh"
          onClick={onRefresh}
        >
          <RotateCcw aria-hidden />
        </Button>
      </div>

      {state?.handOff ? (
        <div className="flex items-center gap-2 border-t bg-muted/40 px-3 py-1.5 text-small">
          <TriangleAlert
            className="size-4 shrink-0 text-amber-700 dark:text-amber-400"
            aria-hidden
          />
          <p className="flex-1">{state.handOff}</p>
          {handOff}
        </div>
      ) : null}
      {sync.failure || query.error ? (
        <div className="px-3 pb-2">
          {sync.failure ? (
            <GitError {...sync.failure} onClose={sync.closeFailure} handOff={handOff} />
          ) : query.error ? (
            <GitError
              title="Couldn't read the branches"
              error={query.error}
              onClose={onRefresh}
              handOff={handOff}
            />
          ) : null}
        </div>
      ) : null}

      {question?.type === "branches" && refs ? (
        <BranchDialog refs={refs} onChoose={choose} onClose={close} />
      ) : null}
      {question?.type === "push" ? (
        <ConfirmDialog
          title={`Push “${question.target.branch}” for the first time?`}
          confirmLabel="Push"
          variant="default"
          onConfirm={() => {
            sync.start({ type: "push", branch: question.target.branch, first: true });
          }}
          onClose={close}
        >
          <p>
            This pushes it to <b>{question.target.branch}</b> on <b>{question.target.remote}</b>.
            From then on, your branch follows that one. Everyone who can see the remote can see its
            commits.
          </p>
          <AffectedList label="Where it's pushed to" names={question.target.urls} wrap />
        </ConfirmDialog>
      ) : null}
      {question?.type === "switch" ? (
        <ConfirmDialog
          title={`Switch to “${branchLabel(question.branch)}” with uncommitted changes?`}
          confirmLabel="Switch"
          variant="default"
          onConfirm={() => {
            switchTo(question.branch, true);
          }}
          onClose={close}
        >
          <p>
            These changes come along to the other branch. If one would be overwritten, git refuses
            and nothing changes.
          </p>
          <AffectedList
            label="Uncommitted changes"
            names={changes.changes.map((change) => change.path)}
          />
          {changes.total > changes.changes.length ? (
            <p>And {changes.total - changes.changes.length} more.</p>
          ) : null}
        </ConfirmDialog>
      ) : null}
    </div>
  );
}

function Running({ run, onCancel }: { run: SyncRun; onCancel: () => void }) {
  const label = run.cancelling ? "Cancelling…" : run.label;
  return (
    <>
      <div className="flex min-w-0 flex-1 items-center gap-2 text-small">
        <span role="status" className="shrink-0">
          {label}
        </span>
        {run.percent !== null ? (
          <>
            <Progress value={run.percent} aria-label={label} className="h-1.5 max-w-40" />
            <span className="truncate text-caption text-muted-foreground tabular-nums">
              {run.step} {run.percent}%
            </span>
          </>
        ) : null}
      </div>
      {run.canCancel ? (
        <Button variant="outline" size="sm" disabled={run.cancelling} onClick={onCancel}>
          Cancel
        </Button>
      ) : null}
    </>
  );
}
