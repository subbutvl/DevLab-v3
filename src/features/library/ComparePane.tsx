import { Pin, PinOff } from "lucide-react";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { Button } from "@/components/ui/button";
import type { ContextFile } from "@/core/context/find";
import { useOpenedFile } from "@/features/files";
import { SideBySide } from "./SideBySide";

export interface ComparePaneProps {
  left: ContextFile;
  right: ContextFile;
  /** The left one was chosen. Otherwise, it's the main version. */
  pinned: boolean;
  /** Keeps this file on the left. Null goes back to the main version. */
  onPin: (key: string | null) => void;
}

/** Two different files, side by side. */
export function ComparePane({ left, right, pinned, onPin }: ComparePaneProps) {
  const leftFile = useOpenedFile(left.project.path, left.path);
  const rightFile = useOpenedFile(right.project.path, right.path);
  const failed = [leftFile, rightFile].find((query) => query.isError);

  let body: ReactNode;
  if (failed?.error) {
    body = (
      <ErrorPanel
        title="Couldn't read both files"
        error={failed.error}
        onRetry={() => void failed.refetch()}
      />
    );
  } else if (!leftFile.data || !rightFile.data) {
    body = (
      <div role="status" aria-label="Loading the files" className="p-4">
        <div className="h-24 animate-pulse rounded-lg bg-muted" />
      </div>
    );
  } else if (leftFile.data.content.kind !== "text" || rightFile.data.content.kind !== "text") {
    body = (
      <EmptyState
        icon={Pin}
        title="These files can't be compared"
        hint="One of them isn't text any more, or is too large now. Refresh the list."
      />
    );
  } else {
    body = (
      <SideBySide
        // Another pair starts at the top.
        key={`${left.key} ${right.key}`}
        left={leftFile.data.content.text}
        right={rightFile.data.content.text}
        label={`${name(left)} and ${name(right)}`}
      />
    );
  }

  return (
    <section aria-label="Comparison" className="flex min-h-0 flex-1 flex-col">
      <div className="grid shrink-0 grid-cols-2 border-b">
        <Title file={left}>
          {pinned ? (
            <Button
              variant="ghost"
              size="icon-xs"
              title="Show the main version on the left"
              aria-label="Show the main version on the left"
              onClick={() => {
                onPin(null);
              }}
            >
              <PinOff aria-hidden />
            </Button>
          ) : null}
        </Title>
        <Title file={right}>
          <Button
            variant="ghost"
            size="icon-xs"
            title="Keep this file on the left"
            aria-label="Keep this file on the left"
            onClick={() => {
              onPin(right.key);
            }}
          >
            <Pin aria-hidden />
          </Button>
        </Title>
      </div>
      {body}
    </section>
  );
}

function name(file: ContextFile): string {
  return `${file.project.name}: ${file.path}`;
}

function Title({ file, children }: { file: ContextFile; children: ReactNode }) {
  return (
    <div className="flex min-h-11 min-w-0 items-center gap-1 px-3 py-1.5 first:border-r">
      <div className="min-w-0 flex-1" title={name(file)}>
        <h2 className="truncate text-small">{file.project.name}</h2>
        <p className="truncate font-mono text-caption text-muted-foreground">{file.path}</p>
      </div>
      {children}
    </div>
  );
}
