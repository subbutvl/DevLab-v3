import { GitBranch } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { useGitVersion } from "@/features/activity";
import { GitRepository, type GitView } from "@/features/git";
import { useLauncher } from "@/features/launch";
import { LIBRARY_PROJECT, type LibraryState } from "@/lib/ipc/library";
import { CommitCheckDialog } from "./CommitCheckDialog";
import { LibraryGate } from "./LibraryGate";
import { RemoteBar } from "./RemoteBar";
import { useCommitCheck } from "./useCommitCheck";
import { useRefreshLibrary } from "./useLibrary";

/** Commits the library's changes, and fetches, pulls and pushes (SPEC-phase-3.md §5). */
export function SyncView() {
  const version = useGitVersion();
  if (version.data === null) {
    return (
      <EmptyState
        icon={GitBranch}
        title="Git isn't installed"
        hint="Install git, then restart DevLab."
      />
    );
  }
  return <LibraryGate>{(library) => <Sync key={library.path} library={library} />}</LibraryGate>;
}

function Sync({ library }: { library: LibraryState }) {
  const [view, setView] = useState<GitView>("changes");
  const refresh = useRefreshLibrary();
  const launcher = useLauncher({ remember: false });
  const { check, question, answer } = useCommitCheck(LIBRARY_PROJECT);
  const target = {
    id: LIBRARY_PROJECT,
    name: library.name,
    path: LIBRARY_PROJECT,
    editorId: null,
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <RemoteBar />
      <GitRepository
        project={target}
        view={view}
        onViewChange={setView}
        handOff={{
          editorLabel: `Open in ${launcher.editorFor(target)?.label ?? "editor"}`,
          openEditor: () => {
            launcher.openEditor(target);
          },
          terminalLabel: `Open in ${launcher.terminal?.label ?? "terminal"}`,
          openTerminal: () => {
            launcher.openTerminal(target);
          },
        }}
        // Pulling and switching branches change the items, and a fetch can fix the remote.
        onChanged={() => void refresh()}
        checkCommit={check}
      />
      {question ? <CommitCheckDialog check={question} onAnswer={answer} /> : null}
    </div>
  );
}
