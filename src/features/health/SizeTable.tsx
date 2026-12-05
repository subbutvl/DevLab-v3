import { Link } from "@tanstack/react-router";
import { FolderOpen } from "lucide-react";
import { FlagBadge } from "@/components/common/FlagBadge";
import { Button } from "@/components/ui/button";
import type { SizeRow, SizeSort } from "@/core/health/sizes";
import type { Project } from "@/core/types";
import { formatBytes, formatRelativeTime } from "@/lib/utils/format";
import { SortHeader } from "./SortHeader";

export interface SizeTableProps {
  /** Already sorted and filtered. */
  rows: readonly SizeRow<Project>[];
  sort: SizeSort;
  descending: boolean;
  onSort: (sort: SizeSort) => void;
  busy: boolean;
  onMeasure: (project: Project) => void;
  onReveal: (project: Project) => void;
}

/** Every project with its size. */
export function SizeTable(props: SizeTableProps) {
  const { rows, busy, onMeasure, onReveal } = props;
  const sorting = { sort: props.sort, descending: props.descending, onSort: props.onSort };
  return (
    <table className="w-full text-small">
      <caption className="sr-only">Disk size of each project</caption>
      <thead className="sticky top-0 z-10 bg-background text-left text-caption text-muted-foreground">
        <tr className="border-b">
          <SortHeader label="Project" value="name" className="w-1/2 px-4" {...sorting} />
          <SortHeader label="Size" value="size" align="right" className="px-2" {...sorting} />
          <SortHeader
            label="Build folders"
            value="artifacts"
            align="right"
            className="px-2"
            {...sorting}
          />
          <SortHeader label="Measured" value="measured" className="px-2" {...sorting} />
          <th scope="col" className="px-4 py-1.5">
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ project, size, artifactBytes, old, incomplete }) => (
          <tr key={project.id} className="border-b last:border-b-0">
            <th scope="row" className="max-w-0 px-4 py-1.5 text-left font-normal">
              <Link
                to="/projects/$projectId"
                params={{ projectId: project.id }}
                className="block truncate rounded-sm font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                {project.name}
              </Link>
              <div className="truncate text-caption text-muted-foreground">{project.path}</div>
            </th>
            <td className="px-2 py-1.5 text-right tabular-nums">
              {size ? formatBytes(size.totalBytes) : "–"}
            </td>
            <td className="px-2 py-1.5 text-right tabular-nums">
              {size ? (
                <span
                  title={size.artifacts.map((a) => `${a.path}: ${formatBytes(a.bytes)}`).join("\n")}
                >
                  {formatBytes(artifactBytes)}
                </span>
              ) : (
                "–"
              )}
            </td>
            <td className="px-2 py-1.5">
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-muted-foreground">
                  {size ? formatRelativeTime(size.measuredAt) : "Not yet"}
                </span>
                {old ? (
                  <FlagBadge
                    tone="warning"
                    label="Old"
                    description="The project changed after it was measured."
                  />
                ) : null}
                {incomplete ? (
                  <FlagBadge
                    tone="warning"
                    label="Incomplete"
                    description={
                      size?.truncated
                        ? "It has more than 2,000,000 files and folders, so not all were counted."
                        : "Some folders couldn't be read, so they aren't counted."
                    }
                  />
                ) : null}
              </div>
            </td>
            <td className="px-4 py-1.5">
              <div className="flex items-center justify-end gap-0.5">
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Show the folder of ${project.name}`}
                  title="Show the folder"
                  onClick={() => {
                    onReveal(project);
                  }}
                >
                  <FolderOpen aria-hidden />
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  aria-disabled={busy}
                  aria-label={`Measure ${project.name}`}
                  onClick={() => {
                    if (!busy) onMeasure(project);
                  }}
                >
                  Measure
                </Button>
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
