import { FileText, Folder, Layers } from "lucide-react";
import { EmptyState } from "@/components/common/EmptyState";
import { showCommand } from "@/core/projects/newProject";
import type { StackNote } from "@/core/stack/notes";
import { previewCommands, previewTree, type StackSet, type TreeRow } from "@/core/stack/preview";

import { StackNotes } from "./StackNotes";

const BY = { adds: "added by DevLab", changes: "changed by DevLab" };

export interface StackPreviewProps {
  /** Null if the choices can't be created yet. */
  set: StackSet | null;
  name: string;
  /** The chosen basic files. */
  adds: readonly string[];
  notes: readonly StackNote[];
}

/** The files and commands. Nothing has been created, and nothing is run to show this. */
export function StackPreview({ set, name, adds, notes }: StackPreviewProps) {
  if (set === null) {
    return (
      <EmptyState
        icon={Layers}
        title="Nothing to preview yet"
        hint="Your choices on the right say what is missing."
      />
    );
  }
  const rows = previewTree(set.files ?? [], {
    adds: [...set.adds, ...adds],
    changes: set.changes,
  });
  return (
    <div className="flex flex-col gap-5">
      <StackNotes notes={notes} />
      <section aria-labelledby="preview-commands" className="flex flex-col gap-2">
        <h2 id="preview-commands" className="text-title">
          Commands
        </h2>
        <ol className="flex flex-col gap-1 rounded-md border bg-muted/40 p-2 font-mono text-small">
          {previewCommands(set, name).map((command, index) => (
            <li key={index} className="wrap-anywhere">
              {showCommand(command)}
            </li>
          ))}
        </ol>
        {set.copies === null ? null : (
          <p className="text-small">
            This downloads <span className="font-mono">{set.copies}</span>. Then DevLab copies its
            files. No code from it runs.
          </p>
        )}
        <p className="text-caption text-muted-foreground">
          In short. DevLab shows exactly what runs, with all options and full paths, before anything
          starts.
        </p>
      </section>

      <section aria-labelledby="preview-files" className="flex flex-col gap-2">
        <h2 id="preview-files" className="text-title">
          Files
        </h2>
        {set.files === null ? (
          <p className="text-small text-muted-foreground">
            The template&apos;s files depend on the version of its tool, so they aren&apos;t listed.
            {rows.length > 0 ? " DevLab adds these, unless the tool creates them:" : null}
          </p>
        ) : null}
        {rows.length > 0 ? (
          <ul
            aria-label={`Files of ${name}`}
            className="rounded-md border p-2 font-mono text-small"
          >
            {rows.map((row) => (
              <Row key={`${row.kind}:${row.path}`} row={row} />
            ))}
          </ul>
        ) : null}
        <p className="text-caption text-muted-foreground">
          Files from your library and Git aren&apos;t part of this list.
        </p>
      </section>
    </div>
  );
}

function Row({ row }: { row: TreeRow }) {
  const Icon = row.kind === "folder" ? Folder : FileText;
  return (
    <li
      className="flex items-center gap-1.5 py-0.5"
      style={{ paddingInlineStart: `${String(row.depth)}rem` }}
    >
      <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      {/* A screen reader has no indentation, so it gets the whole path. */}
      <span className="sr-only">{row.kind === "folder" ? `Folder ${row.path}` : row.path}</span>
      <span className="min-w-0 truncate" title={row.path} aria-hidden>
        {row.name}
      </span>
      {row.by === null ? null : (
        <span className="ml-auto shrink-0 pl-2 font-sans text-caption text-muted-foreground">
          {BY[row.by]}
        </span>
      )}
    </li>
  );
}
