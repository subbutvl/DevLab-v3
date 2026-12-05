import { Link } from "@tanstack/react-router";
import { StatusBadge } from "@/components/common/StatusBadge";
import type { TriageRow, TriageSort } from "@/core/health/triage";
import type { Project } from "@/core/types";
import { cn } from "@/lib/utils";
import { formatRelativeTime } from "@/lib/utils/format";
import { SortHeader } from "./SortHeader";
import { BUCKET_DOTS, BUCKET_LABELS, FINDING_HINTS, findingLabel } from "./triageLabels";

export interface TriageTableProps {
  /** Already sorted and filtered. */
  rows: readonly TriageRow<Project>[];
  sort: TriageSort;
  descending: boolean;
  onSort: (sort: TriageSort) => void;
}

/** Every project with its bucket, score and findings. */
export function TriageTable({ rows, ...sorting }: TriageTableProps) {
  return (
    <table className="w-full text-small">
      <caption className="sr-only">Projects by bucket</caption>
      <thead className="sticky top-0 z-10 bg-background text-left text-caption text-muted-foreground">
        <tr className="border-b">
          <SortHeader label="Project" value="name" className="w-1/3 px-4" {...sorting} />
          <SortHeader label="Bucket" value="bucket" className="px-2" {...sorting} />
          <SortHeader label="Score" value="score" align="right" className="px-2" {...sorting} />
          <th scope="col" className="px-2 py-1.5 font-medium">
            What exists only here
          </th>
          <SortHeader label="Activity" value="activity" className="px-4" {...sorting} />
        </tr>
      </thead>
      <tbody>
        {rows.map(({ project, bucket, findings, score, status }) => (
          <tr key={project.id} className="border-b align-top last:border-b-0">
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
            <td className="px-2 py-1.5 whitespace-nowrap">
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden className={cn("size-2 rounded-full", BUCKET_DOTS[bucket])} />
                {BUCKET_LABELS[bucket]}
              </span>
            </td>
            <td className="px-2 py-1.5 text-right tabular-nums">{score}</td>
            <td className="px-2 py-1.5">
              {findings.length === 0 ? (
                <span className="text-muted-foreground">Nothing</span>
              ) : (
                <ul className="flex flex-wrap gap-x-3 gap-y-0.5">
                  {findings.map((finding) => (
                    <li key={finding} title={FINDING_HINTS[finding]}>
                      {findingLabel(finding, project.git)}
                    </li>
                  ))}
                </ul>
              )}
            </td>
            <td className="px-4 py-1.5 whitespace-nowrap">
              {status === null ? (
                <span className="text-muted-foreground">Not known yet</span>
              ) : (
                <span className="inline-flex items-center gap-2">
                  <StatusBadge status={status} />
                  <span className="text-muted-foreground">
                    {formatRelativeTime(project.lastActivityAt)}
                  </span>
                </span>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
