import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { BookOpen, RotateCcw } from "lucide-react";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { PageHeader } from "@/components/common/PageHeader";
import { SegmentedControl } from "@/components/common/SegmentedControl";
import { Button } from "@/components/ui/button";
import { LIBRARY_PROJECT } from "@/lib/ipc/library";
import { queryKeys } from "@/lib/queryKeys";
import { pluralize } from "@/lib/utils/format";
import { CompareView } from "./CompareView";
import { ContextNotices } from "./ContextNotices";
import { FilesView } from "./FilesView";
import { ItemsView } from "./ItemsView";
import { KitsView } from "./kits/KitsView";
import { SyncView } from "./SyncView";
import { useContextFiles } from "./queries";
import { useRefreshLibrary } from "./useLibrary";

/** The user's library, its kits and repository, the projects' AI files, or comparing those. */
export type LibraryView = "items" | "kits" | "sync" | "files" | "compare";

export interface LibraryPageProps {
  view: LibraryView;
}

/** The AI context library (SPEC-phase-3.md). */
export function LibraryPage({ view }: LibraryPageProps) {
  // Only the other views search the projects.
  return view === "items" || view === "kits" || view === "sync" ? (
    <OwnPage view={view} />
  ) : (
    <FoundPage view={view} />
  );
}

function OwnPage({ view }: { view: "items" | "kits" | "sync" }) {
  const queryClient = useQueryClient();
  const refresh = useRefreshLibrary();
  const reading = useIsFetching({ queryKey: queryKeys.library.all });
  const readingGit = useIsFetching({ queryKey: queryKeys.git.repo(LIBRARY_PROJECT) });
  return (
    <>
      <LibraryHeader
        view={view}
        meta={undefined}
        busy={reading + readingGit > 0}
        onRefresh={() => {
          void refresh();
          void queryClient.invalidateQueries({ queryKey: queryKeys.git.repo(LIBRARY_PROJECT) });
        }}
      />
      {view === "items" ? <ItemsView /> : view === "kits" ? <KitsView /> : <SyncView />}
    </>
  );
}

/** Finds and compares files (SPEC-phase-3.md §2 and §3). Read-only. */
function FoundPage({ view }: { view: "files" | "compare" }) {
  const { files, failed, projectCount } = useContextFiles();
  const error = failed?.error ?? files.error;
  const found = files.data;

  let content: ReactNode;
  if (error) {
    content = (
      <ErrorPanel
        title="Couldn't look for AI context files"
        error={error}
        onRetry={() => void (failed ?? files).refetch()}
      />
    );
  } else if (!found) {
    content = (
      <div role="status" aria-label="Looking for AI context files" className="p-4">
        <div className="h-40 w-80 animate-pulse rounded-lg bg-muted" />
      </div>
    );
  } else if (found.files.length === 0) {
    content = (
      <>
        <ContextNotices found={found} />
        <EmptyState
          icon={BookOpen}
          title="No AI context files found"
          hint={
            projectCount === 0
              ? "Import projects first. Then DevLab looks for files such as CLAUDE.md and AGENTS.md in them."
              : "DevLab looked for files such as CLAUDE.md, AGENTS.md and .cursor/rules in your projects."
          }
        />
      </>
    );
  } else {
    content = (
      <>
        <ContextNotices found={found} />
        {view === "compare" ? (
          <CompareView files={found.files} foundAt={files.dataUpdatedAt} />
        ) : (
          <FilesView files={found.files} />
        )}
      </>
    );
  }

  return (
    <>
      <LibraryHeader
        view={view}
        meta={
          found
            ? `${pluralize(found.files.length, "AI context file")} in ${pluralize(projectCount, "project")}`
            : undefined
        }
        busy={files.isFetching}
        onRefresh={() => void files.refetch()}
      />
      {content}
    </>
  );
}

interface LibraryHeaderProps {
  view: LibraryView;
  meta: string | undefined;
  /** It's being read. */
  busy: boolean;
  onRefresh: () => void;
}

function LibraryHeader({ view, meta, busy, onRefresh }: LibraryHeaderProps) {
  const navigate = useNavigate();
  return (
    <PageHeader
      title="Library"
      meta={meta}
      actions={
        <>
          <SegmentedControl<LibraryView>
            label="Library view"
            options={[
              { value: "items", label: "My library" },
              { value: "kits", label: "Kits" },
              { value: "sync", label: "Sync" },
              { value: "files", label: "Found files" },
              { value: "compare", label: "Compare" },
            ]}
            value={view}
            onChange={(next) => {
              void navigate({ to: "/library", search: next === "files" ? {} : { view: next } });
            }}
          />
          <Button
            variant="outline"
            size="sm"
            // Stays focusable while it reads, so the keyboard focus isn't lost.
            aria-disabled={busy}
            onClick={() => {
              if (!busy) onRefresh();
            }}
          >
            <RotateCcw aria-hidden />
            {busy ? "Looking…" : "Refresh"}
          </Button>
        </>
      }
    />
  );
}
