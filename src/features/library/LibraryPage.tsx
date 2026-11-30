import { useNavigate } from "@tanstack/react-router";
import { BookOpen, RotateCcw } from "lucide-react";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { PageHeader } from "@/components/common/PageHeader";
import { SegmentedControl } from "@/components/common/SegmentedControl";
import { Button } from "@/components/ui/button";
import { pluralize } from "@/lib/utils/format";
import { CompareView } from "./CompareView";
import { ContextNotices } from "./ContextNotices";
import { FilesView } from "./FilesView";
import { useContextFiles } from "./queries";

export type LibraryView = "files" | "compare";

export interface LibraryPageProps {
  view: LibraryView;
}

/** Finds and compares the AI context files of all projects (SPEC-phase-3.md §2 and §3). */
export function LibraryPage({ view }: LibraryPageProps) {
  const navigate = useNavigate();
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
      <PageHeader
        title="Library"
        meta={
          found
            ? `${pluralize(found.files.length, "AI context file")} in ${pluralize(projectCount, "project")}`
            : undefined
        }
        actions={
          <>
            <SegmentedControl<LibraryView>
              label="View"
              options={[
                { value: "files", label: "Files" },
                { value: "compare", label: "Compare" },
              ]}
              value={view}
              onChange={(next) => {
                void navigate({
                  to: "/library",
                  search: next === "compare" ? { view: next } : {},
                });
              }}
            />
            <Button
              variant="outline"
              size="sm"
              // Stays focusable while it reads, so the keyboard focus isn't lost.
              aria-disabled={files.isFetching}
              onClick={() => {
                if (!files.isFetching) void files.refetch();
              }}
            >
              <RotateCcw aria-hidden />
              {files.isFetching ? "Looking…" : "Refresh"}
            </Button>
          </>
        }
      />
      {content}
    </>
  );
}
