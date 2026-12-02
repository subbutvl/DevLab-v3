import { FlagBadge } from "@/components/common/FlagBadge";
import { Button } from "@/components/ui/button";
import type { SizeRow } from "@/core/health/sizes";
import type { Project } from "@/core/types";
import { formatBytes, formatRelativeTime } from "@/lib/utils/format";

export interface SizeTableProps {
  rows: readonly SizeRow<Project>[];
  busy: boolean;
  onMeasure: (project: Project) => void;
}

/** Every project with its size, the largest first. */
export function SizeTable({ rows, busy, onMeasure }: SizeTableProps) {
  return (
    <table className="w-full text-small">
      <caption className="sr-only">Disk size of each project</caption>
      <thead className="sticky top-0 bg-background text-left text-caption text-muted-foreground">
        <tr className="border-b">
          <th scope="col" className="w-1/2 px-4 py-1.5 font-medium">
            Project
          </th>
          <th scope="col" className="px-2 py-1.5 text-right font-medium">
            Size
          </th>
          <th scope="col" className="px-2 py-1.5 text-right font-medium">
            Build folders
          </th>
          <th scope="col" className="px-2 py-1.5 font-medium">
            Measured
          </th>
          <th scope="col" className="px-4 py-1.5">
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ project, size, artifactBytes, old, incomplete }) => (
          <tr key={project.id} className="border-b last:border-b-0">
            <th scope="row" className="max-w-0 px-4 py-1.5 text-left font-normal">
              <div className="truncate font-medium">{project.name}</div>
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
            <td className="px-4 py-1.5 text-right">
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
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
