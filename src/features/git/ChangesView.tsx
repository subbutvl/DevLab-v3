import { Check, GitBranch } from "lucide-react";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import {
  findItem,
  groupChanges,
  pathsOf,
  type ChangeItem,
  type RepoChanges,
} from "@/core/git/changes";
import { ChangesList } from "./ChangesList";
import { CommitForm } from "./CommitForm";
import { DiffPane } from "./DiffPane";
import { useGitAction, type CommitCheckFn } from "./queries";

export interface ChangesViewProps {
  project: { id: string; path: string };
  info: RepoChanges;
  onCommitted: () => void;
  checkCommit: CommitCheckFn | undefined;
  handOff: ReactNode;
}

/** The changed files, the diff of one, and the commit form (SPEC-phase-2.md §4). */
export function ChangesView(props: ChangesViewProps) {
  const { project, info, onCommitted, checkCommit, handOff } = props;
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

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex w-80 shrink-0 flex-col border-r">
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
        <CommitForm
          project={project}
          info={info}
          onCommitted={onCommitted}
          check={checkCommit}
          handOff={handOff}
        />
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
  );
}
