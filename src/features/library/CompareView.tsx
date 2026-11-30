import { Columns2 } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { Progress } from "@/components/ui/progress";
import { describeSkipped, type ContextComparison } from "@/core/context/compare";
import type { ContextFile } from "@/core/context/find";
import { pluralize } from "@/lib/utils/format";
import { ComparePane } from "./ComparePane";
import { ContextPreview } from "./ContextPreview";
import { GroupList } from "./GroupList";
import { useComparison } from "./useComparison";

export interface CompareViewProps {
  files: readonly ContextFile[];
  /** When they were found. */
  foundAt: number;
}

/** Finds identical and similar files, and compares two (SPEC-phase-3.md §3). Read-only. */
export function CompareView({ files, foundAt }: CompareViewProps) {
  const { query, progress } = useComparison(files, foundAt);
  if (query.isError) {
    return (
      <ErrorPanel
        title="Couldn't compare the files"
        error={query.error}
        onRetry={() => void query.refetch()}
      />
    );
  }
  if (!query.data) return <Working progress={progress} />;
  return <Comparison key={foundAt} comparison={query.data} />;
}

function Working({ progress }: { progress: { done: number; total: number } | null }) {
  const { done, total } = progress ?? { done: 0, total: 0 };
  const reading = total === 0 || done < total;
  return (
    <div className="flex max-w-80 flex-col gap-2 p-4">
      <p role="status" className="text-small">
        {reading ? "Reading the files…" : "Looking for similar files…"}
      </p>
      <Progress
        aria-label="Comparing"
        value={total === 0 ? 0 : (done / total) * 100}
        className="h-1.5"
      />
      {total > 0 ? (
        <p className="text-caption text-muted-foreground tabular-nums">
          {done} of {total}
        </p>
      ) : null}
    </div>
  );
}

function Comparison({ comparison }: { comparison: ContextComparison }) {
  const { groups, alone, skipped } = comparison;
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [pinnedKey, setPinnedKey] = useState<string | null>(null);

  /** Each file, and the first one of the main version in its group. */
  const places = useMemo(() => {
    const found = new Map<string, { file: ContextFile; main: ContextFile }>();
    for (const { versions } of groups) {
      const main = versions[0]?.files[0];
      if (!main) continue;
      for (const file of versions.flatMap((version) => version.files)) {
        found.set(file.key, { file, main });
      }
    }
    return found;
  }, [groups]);
  const selected = selectedKey === null ? undefined : places.get(selectedKey);
  const pinned = pinnedKey === null ? undefined : places.get(pinnedKey)?.file;
  const left = pinned ?? selected?.main;

  const skippedText = describeSkipped(skipped);
  const summary = (
    <div role="status" className="border-b px-3 py-2 text-caption text-muted-foreground">
      <p>
        {groups.length === 0
          ? "No identical or similar files."
          : `${pluralize(groups.length, "group")} of identical or similar files.`}
        {alone > 0 ? ` ${pluralize(alone, "other file")} compared.` : null}
      </p>
      {skippedText ? <p>Not compared: {skippedText}.</p> : null}
    </div>
  );

  let pane: ReactNode;
  if (!selected || !left) {
    pane = (
      <EmptyState
        icon={Columns2}
        title="No file selected"
        hint="Choose a file to compare it with the main version of its group."
      />
    );
  } else if (selected.file.key === left.key) {
    // There is nothing to compare it with yet, but it can be read.
    pane = <ContextPreview key={left.key} file={left} />;
  } else {
    pane = (
      <ComparePane
        left={left}
        right={selected.file}
        pinned={pinned !== undefined}
        onPin={setPinnedKey}
      />
    );
  }

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex w-1/3 min-w-72 shrink-0 flex-col border-r">
        {summary}
        {groups.length > 0 ? (
          <GroupList groups={groups} selected={selectedKey} onSelect={setSelectedKey} />
        ) : (
          <EmptyState
            icon={Columns2}
            title="Nothing to compare"
            hint="DevLab compares files of the same type. At least 80% of their lines have to be the same."
          />
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">{pane}</div>
    </div>
  );
}
