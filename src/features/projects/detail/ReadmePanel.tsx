import { FileText, Pencil } from "lucide-react";
import { lazy, Suspense } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { Button } from "@/components/ui/button";
import type { Project } from "@/core/types";
import { useReadme } from "../queries";
import { whyUnavailable } from "../unavailable";
import { Panel } from "@/components/common/Panel";

const Markdown = lazy(async () => {
  const { Markdown: component } = await import("@/components/common/Markdown");
  return { default: component };
});

export interface ReadmePanelProps {
  project: Project;
  onOpenFile: (path: string, options?: { edit: boolean }) => void;
}

export function ReadmePanel({ project, onOpenFile }: ReadmePanelProps) {
  const available = whyUnavailable(project) === null;
  const readme = useReadme(project.path, { enabled: available });

  let content;
  if (!available) {
    content = (
      <EmptyState
        icon={FileText}
        title="README not available"
        hint="DevLab can't read this project's folder right now."
      />
    );
  } else if (readme.isError) {
    content = (
      <ErrorPanel
        title="Couldn't read the README"
        error={readme.error}
        onRetry={() => void readme.refetch()}
      />
    );
  } else if (readme.isPending) {
    content = <Loading />;
  } else if (readme.data === null) {
    content = (
      <EmptyState
        icon={FileText}
        title="No README"
        hint="Add a README.md to the project's folder to see it here."
      />
    );
  } else {
    content = (
      <>
        {readme.data.truncated ? (
          <p className="text-small text-muted-foreground">
            This README is very long. Only the beginning is shown.
          </p>
        ) : null}
        <Suspense fallback={<Loading />}>
          <Markdown
            text={readme.data.content}
            files={{
              folder: "",
              onOpen: (path) => {
                onOpenFile(path);
              },
            }}
          />
        </Suspense>
      </>
    );
  }

  const name = available && !readme.isError ? readme.data?.name : undefined;
  return (
    <Panel
      title={name ?? "README"}
      meta={
        name ? (
          <Button
            variant="outline"
            size="xs"
            aria-label={`Edit ${name}`}
            onClick={() => {
              onOpenFile(name, { edit: true });
            }}
          >
            <Pencil aria-hidden />
            Edit
          </Button>
        ) : undefined
      }
    >
      {content}
    </Panel>
  );
}

function Loading() {
  return (
    <div role="status" aria-label="Loading the README" className="flex flex-col gap-2">
      <div className="h-5 w-1/3 animate-pulse rounded-md bg-muted" />
      <div className="h-16 animate-pulse rounded-md bg-muted" />
    </div>
  );
}
