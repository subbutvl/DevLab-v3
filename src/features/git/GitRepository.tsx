import { Code, SquareTerminal, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { SegmentedControl } from "@/components/common/SegmentedControl";
import { Button } from "@/components/ui/button";
import { OPERATION_LABELS, type RepoChanges } from "@/core/git/changes";
import { ChangesView } from "./ChangesView";
import { HistoryView } from "./HistoryView";
import { SyncBar } from "./SyncBar";
import {
  useBusy,
  useChanges,
  useRefreshChanges,
  useRefreshOnFocus,
  type CommitCheckFn,
} from "./queries";

export interface HandOffActions {
  editorLabel: string;
  openEditor: () => void;
  terminalLabel: string;
  openTerminal: () => void;
}

export type GitView = "changes" | "history";

export interface GitRepositoryProps {
  /** A project, or the library. */
  project: { id: string; path: string };
  handOff: HandOffActions;
  view: GitView;
  onViewChange: (view: GitView) => void;
  /** After a commit, or an action with the remote or branches. */
  onChanged: () => void;
  checkCommit?: CommitCheckFn;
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

/** The changes, remote, branches and history of a repository. */
export function GitRepository(props: GitRepositoryProps) {
  const { project, handOff, view, onViewChange, onChanged, checkCommit } = props;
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
    <Content
      project={project}
      info={changes.data}
      view={view}
      onViewChange={onViewChange}
      onRefresh={() => void refresh()}
      onChanged={onChanged}
      checkCommit={checkCommit}
      handOff={buttons}
    />
  );
}

interface ContentProps {
  project: { id: string; path: string };
  info: RepoChanges;
  view: GitView;
  onViewChange: (view: GitView) => void;
  onRefresh: () => void;
  onChanged: () => void;
  checkCommit: CommitCheckFn | undefined;
  handOff: ReactNode;
}

function Content(props: ContentProps) {
  const { project, info, view, onViewChange, onRefresh, onChanged, checkCommit, handOff } = props;
  const busy = useBusy(project.path);
  const incomplete = info.total > info.changes.length;

  const notice = info.operation
    ? `A ${OPERATION_LABELS[info.operation]} is in progress. Finish or cancel it in an editor or terminal.`
    : info.changes.some((change) => change.conflict)
      ? "There are conflicts. Resolve them in an editor or terminal."
      : incomplete
        ? `Only the first ${String(info.changes.length)} of ${String(info.total)} changes are shown.`
        : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SyncBar
        views={
          <SegmentedControl<GitView>
            label="View"
            options={[
              { value: "changes", label: "Changes" },
              { value: "history", label: "History" },
            ]}
            value={view}
            onChange={onViewChange}
          />
        }
        projectPath={project.path}
        changes={info}
        busy={busy}
        onRefresh={onRefresh}
        onChanged={onChanged}
        handOff={handOff}
      />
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
      {view === "history" ? (
        <HistoryView projectPath={project.path} handOff={handOff} />
      ) : (
        <ChangesView
          project={project}
          info={info}
          onCommitted={onChanged}
          checkCommit={checkCommit}
          handOff={handOff}
        />
      )}
    </div>
  );
}
