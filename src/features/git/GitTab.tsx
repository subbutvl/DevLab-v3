import { Check, Code, GitBranch, RotateCcw, SquareTerminal, TriangleAlert } from "lucide-react";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { Button } from "@/components/ui/button";
import {
  findItem,
  groupChanges,
  OPERATION_LABELS,
  pathsOf,
  type ChangeItem,
  type RepoChanges,
} from "@/core/git/changes";
import type { Project } from "@/core/types";
import { useGitVersion } from "@/features/activity";
import { ChangesList } from "./ChangesList";
import { CommitForm } from "./CommitForm";
import { DiffPane } from "./DiffPane";
import { useChanges, useGitAction, useRefreshChanges, useRefreshOnFocus } from "./queries";

export interface HandOffActions {
  editorLabel: string;
  openEditor: () => void;
  terminalLabel: string;
  openTerminal: () => void;
}

export interface GitTabProps {
  project: Project;
  /** Why its folder can't be read, or null. */
  unavailable: string | null;
  handOff: HandOffActions;
  onCommitted: () => void;
}

/** A project's git changes (SPEC-phase-2.md §4). */
export function GitTab(props: GitTabProps) {
  const { project, unavailable } = props;
  const version = useGitVersion();
  if (unavailable !== null) {
    return <Unavailable title="Git not available" hint={`${unavailable}.`} />;
  }
  if (version.data === null) {
    return <Unavailable title="Git isn't installed" hint="Install git, then restart DevLab." />;
  }
  if (!project.hasGit) {
    return (
      <Unavailable
        title="Not a git repository"
        hint="If you set one up, choose Refresh in this project's menu."
      />
    );
  }
  return <Repository {...props} />;
}

function Unavailable({ title, hint }: { title: string; hint: string }) {
  return <EmptyState icon={GitBranch} title={title} hint={hint} />;
}

function HandOff({ editorLabel, openEditor, terminalLabel, openTerminal }: HandOffActions) {
  return (
    <div className="flex flex-wrap gap-1.5">
      <Button type="button" variant="outline" size="xs" onClick={openTerminal}>
        <SquareTerminal aria-hidden />
        {terminalLabel}
      </Button>
      <Button type="button" variant="outline" size="xs" onClick={openEditor}>
        <Code aria-hidden />
        {editorLabel}
      </Button>
    </div>
  );
}

function Repository({ project, handOff, onCommitted }: GitTabProps) {
  const changes = useChanges(project.path);
  const refresh = useRefreshChanges(project.path);
  useRefreshOnFocus(refresh);
  const buttons = <HandOff {...handOff} />;

  if (changes.isError) {
    return (
      <div>
        <ErrorPanel
          title="Couldn't read the changes"
          error={changes.error}
          onRetry={() => void changes.refetch()}
        />
        <div className="px-4">{buttons}</div>
      </div>
    );
  }
  if (!changes.data) {
    return (
      <div role="status" aria-label="Loading the changes" className="p-4">
        <div className="h-24 w-80 animate-pulse rounded-lg bg-muted" />
      </div>
    );
  }
  return (
    <Changes
      project={project}
      info={changes.data}
      onRefresh={() => void refresh()}
      onCommitted={onCommitted}
      handOff={buttons}
    />
  );
}

interface ChangesProps {
  project: Project;
  info: RepoChanges;
  onRefresh: () => void;
  onCommitted: () => void;
  handOff: ReactNode;
}

function Changes({ project, info, onRefresh, onCommitted, handOff }: ChangesProps) {
  const { mutation, busy } = useGitAction(project.path);
  const [wanted, setWanted] = useState<ChangeItem | null>(null);
  const groups = useMemo(() => groupChanges(info.changes), [info.changes]);
  const items = useMemo(() => groups.flatMap((group) => group.items), [groups]);
  const selected = findItem(items, wanted);
  const incomplete = info.total > info.changes.length;

  const { mutate } = mutation;
  const toggle = useCallback(
    (list: readonly ChangeItem[]) => {
      const paths = pathsOf(list);
      const [first] = list;
      if (!first || paths.length === 0 || busy) return;
      mutate({ type: first.group === "staged" ? "unstage" : "stage", paths });
    },
    [mutate, busy],
  );

  const notice = info.operation
    ? `A ${OPERATION_LABELS[info.operation]} is in progress. Finish or cancel it in an editor or terminal.`
    : info.changes.some((change) => change.conflict)
      ? "There are conflicts. Resolve them in an editor or terminal."
      : incomplete
        ? `Only the first ${String(info.changes.length)} of ${String(info.total)} changes are shown.`
        : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {notice ? (
        <div
          role="alert"
          className="flex items-center gap-2 border-b border-amber-500/40 bg-amber-500/10 px-3 py-1.5"
        >
          <TriangleAlert
            className="size-4 shrink-0 text-amber-700 dark:text-amber-400"
            aria-hidden
          />
          <p className="flex-1 text-small">{notice}</p>
          {handOff}
        </div>
      ) : null}
      <div className="flex min-h-0 flex-1">
        <div className="flex w-80 shrink-0 flex-col border-r">
          <div className="flex min-h-10 items-center gap-2 border-b px-3 py-1.5 text-small">
            <GitBranch className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <span className="truncate font-mono" title={info.branch ?? undefined}>
              {info.branch ?? "Not on a branch"}
            </span>
            <Button
              variant="ghost"
              size="icon-xs"
              className="ml-auto"
              title="Refresh"
              aria-label="Refresh the changes"
              onClick={onRefresh}
            >
              <RotateCcw aria-hidden />
            </Button>
          </div>
          {items.length === 0 ? (
            <div className="min-h-0 flex-1 overflow-auto">
              <EmptyState icon={Check} title="No changes" hint="Everything is committed." />
            </div>
          ) : (
            <ChangesList
              groups={groups}
              selectedKey={selected?.key ?? null}
              busy={busy}
              incomplete={incomplete}
              onSelect={setWanted}
              onToggle={toggle}
            />
          )}
          <CommitForm project={project} info={info} onCommitted={onCommitted} handOff={handOff} />
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          {selected ? (
            <DiffPane projectPath={project.path} item={selected} handOff={handOff} />
          ) : items.length > 0 ? (
            <EmptyState
              icon={GitBranch}
              title="No file selected"
              hint="Choose a changed file to see its diff."
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
