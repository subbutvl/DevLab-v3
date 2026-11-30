import { lazy, Suspense } from "react";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { EmptyState } from "@/components/common/EmptyState";
import { FileQuestion } from "lucide-react";
import { TextFile } from "@/features/files";
import type { useLibraryFile } from "./useLibrary";

const Markdown = lazy(async () => ({
  default: (await import("@/components/common/Markdown")).Markdown,
}));

export interface ItemContentsProps {
  fileName: string;
  opened: ReturnType<typeof useLibraryFile>;
}

/** The text of a file in the library, read-only. Markdown is rendered. */
export function ItemContents({ fileName, opened }: ItemContentsProps) {
  const loading = (
    <div role="status" aria-label="Loading the file" className="p-4">
      <div className="h-24 animate-pulse rounded-lg bg-muted" />
    </div>
  );
  if (opened.isError) {
    return (
      <ErrorPanel
        title="Couldn't open the file"
        error={opened.error}
        onRetry={() => void opened.refetch()}
      />
    );
  }
  if (!opened.data) return loading;
  const { content } = opened.data;
  if (content.kind !== "text") {
    return (
      <EmptyState
        icon={FileQuestion}
        title="Can't be shown"
        hint="DevLab shows UTF-8 text up to 1 MB here."
      />
    );
  }
  if (!/\.(md|markdown)$/i.test(fileName)) {
    return (
      <TextFile
        file={fileName}
        text={content.text}
        view="source"
        onChange={undefined}
        onOpenFile={() => undefined} // only rendered Markdown has links
      />
    );
  }
  return (
    <Suspense fallback={loading}>
      <div className="p-4">
        {/* Links to files are plain text here: the library isn't a project. */}
        <Markdown text={content.text} />
      </div>
    </Suspense>
  );
}
