import { Bot, RotateCcw } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { Button } from "@/components/ui/button";
import { isItemSource } from "@/core/kits/compose";
import { canUpdate, updateKit, type DriftFile } from "@/core/kits/drift";
import type { Project } from "@/core/types";
import { pluralize } from "@/lib/utils/format";
import { ContextPreview } from "../ContextPreview";
import { ApplyView } from "../kits/ApplyView";
import type { ApplySource } from "../kits/useKits";
import { useLibraryState } from "../useLibrary";
import { ProjectContextList, type ProjectContextRow } from "./ProjectContextList";
import { TrackedPane } from "./TrackedPane";
import { useDrift, useProjectFiles } from "./useProjectContext";

export interface ContextTabProps {
  project: Project;
  /** Why its folder can't be read, or null. */
  unavailable: string | null;
}

/** A project's AI files, its kits, and how they differ from the library (SPEC-phase-3.md §7). */
export function ContextTab({ project, unavailable }: ContextTabProps) {
  if (unavailable !== null) {
    return <EmptyState icon={Bot} title="AI files not available" hint={`${unavailable}.`} />;
  }
  return <ProjectContext project={project} />;
}

/** What "Update from library" applies. */
function updateSource(files: readonly DriftFile[]): ApplySource {
  const kits = new Map(files.map(({ file }) => [file.targetPath, file.kit]));
  return {
    key: `update:${JSON.stringify([...kits])}`,
    kit: updateKit(files),
    kitOf: (path) => kits.get(path) ?? "",
    isUpdate: true,
  };
}

function ProjectContext({ project }: { project: Project }) {
  const drift = useDrift(project);
  const { files, failed } = useProjectFiles(project);
  const library = useLibraryState();
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [updating, setUpdating] = useState<ApplySource | null>(null);

  const rows = useMemo<ProjectContextRow[]>(() => {
    const tracked = drift.data?.files ?? [];
    const paths = new Set(tracked.map(({ file }) => file.targetPath.toLowerCase()));
    const others = (files.data?.files ?? []).filter((file) => !paths.has(file.path.toLowerCase()));
    return [
      ...(tracked.length > 0 ? [{ type: "heading" as const, label: "From the library" }] : []),
      // A manifest can have the same path twice, so the position is part of the key.
      ...tracked.map((item, index): ProjectContextRow => {
        return { type: "tracked", key: `tracked:${String(index)}:${item.file.targetPath}`, item };
      }),
      ...(tracked.length > 0 && others.length > 0
        ? [{ type: "heading" as const, label: "Other AI files" }]
        : []),
      ...others.map((file): ProjectContextRow => ({ type: "found", key: file.key, file })),
    ];
  }, [drift.data, files.data]);

  if (updating && library.data && !library.data.problem) {
    return (
      <ApplyView
        source={updating}
        library={library.data}
        project={project}
        onClose={() => {
          setUpdating(null);
        }}
      />
    );
  }

  const broken = [drift, failed, files].find((query) => query?.isError);
  if (broken?.error) {
    return (
      <ErrorPanel
        title="Couldn't read the AI files"
        error={broken.error}
        onRetry={() => void broken.refetch()}
      />
    );
  }
  if (!drift.data || !files.data) {
    return (
      <div role="status" aria-label="Looking for AI files" className="p-4">
        <div className="h-24 w-80 animate-pulse rounded-lg bg-muted" />
      </div>
    );
  }

  const tracked = drift.data.files;
  const updates = tracked.filter(canUpdate);
  const kits = [...new Set(tracked.map(({ file }) => file.kit))];
  const reading = drift.isFetching || files.isFetching;
  const selected = rows.find((row) => row.type !== "heading" && row.key === selectedKey);

  let pane: ReactNode;
  if (selected?.type === "tracked") {
    pane = (
      <TrackedPane
        key={selected.key}
        project={project}
        item={selected.item}
        onUpdate={() => {
          setUpdating(updateSource([selected.item]));
        }}
      />
    );
  } else if (selected?.type === "found") {
    pane = <ContextPreview key={selected.key} file={selected.file} />;
  } else {
    pane = <EmptyState icon={Bot} title="No file selected" hint="Choose a file to see it." />;
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-11 items-center gap-2 border-b px-3 py-1.5">
        <p role="status" className="min-w-0 flex-1 truncate text-small" title={kits.join(", ")}>
          {tracked.length === 0
            ? "No files from the library are tracked here."
            : `${pluralize(tracked.length, "tracked file")} from ${pluralize(kits.length, kits.some(isItemSource) ? "source" : "kit")}: ${kits.join(", ")}`}
        </p>
        {tracked.length > 0 ? (
          <Button
            variant="outline"
            size="sm"
            disabled={updates.length === 0 || reading}
            onClick={() => {
              setUpdating(updateSource(updates));
            }}
          >
            Update all from library ({updates.length})…
          </Button>
        ) : null}
        <Button
          variant="ghost"
          size="icon-sm"
          title="Refresh"
          aria-label="Refresh"
          // Stays focusable while it reads, so the keyboard focus isn't lost.
          aria-disabled={reading}
          onClick={() => {
            if (reading) return;
            void drift.refetch();
            void files.refetch();
          }}
        >
          <RotateCcw aria-hidden />
        </Button>
      </div>
      {drift.data.problem !== null ? (
        <p
          role="alert"
          className="border-b border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-small"
        >
          Tracked files can&apos;t be shown: {drift.data.problem} You can fix or delete
          .devlab/kit.json.
        </p>
      ) : null}
      {files.data.incomplete ? (
        <p className="border-b border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-small">
          This project may have more AI files than are listed.
        </p>
      ) : null}
      {rows.length === 0 ? (
        <EmptyState
          icon={Bot}
          title="No AI files"
          hint="Apply a kit from Library → Kits, or add a file such as CLAUDE.md or AGENTS.md."
        />
      ) : (
        <div className="flex min-h-0 flex-1">
          <div className="flex w-2/5 min-w-72 shrink-0 flex-col border-r">
            <ProjectContextList rows={rows} selected={selectedKey} onSelect={setSelectedKey} />
          </div>
          <div className="flex min-w-0 flex-1 flex-col">{pane}</div>
        </div>
      )}
    </div>
  );
}
