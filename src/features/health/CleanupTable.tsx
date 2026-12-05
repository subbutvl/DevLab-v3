import { FolderOpen } from "lucide-react";
import { STATUS_LABELS } from "@/components/common/statusLabels";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import type { CleanupCandidate, CleanupSort } from "@/core/health/cleanup";
import type { Project } from "@/core/types";
import { formatBytes } from "@/lib/utils/format";
import { SortHeader } from "./SortHeader";

export interface CleanupTableProps {
  candidates: readonly CleanupCandidate<Project>[];
  /** Keys of the folders that are not checked. */
  unchecked: ReadonlySet<string>;
  onCheck: (keys: readonly string[], checked: boolean) => void;
  sort: CleanupSort;
  descending: boolean;
  onSort: (sort: CleanupSort) => void;
  onReveal: (candidate: CleanupCandidate<Project>) => void;
}

/** The build folders that match the filters, each with a checkbox. */
export function CleanupTable(props: CleanupTableProps) {
  const { candidates, unchecked, onCheck, onReveal } = props;
  const sorting = { sort: props.sort, descending: props.descending, onSort: props.onSort };
  const checkedCount = candidates.filter((c) => !unchecked.has(c.key)).length;
  const all = candidates.map((c) => c.key);
  return (
    <table className="w-full text-small">
      <caption className="sr-only">Build folders that can be cleaned up</caption>
      <thead className="sticky top-0 bg-background text-left text-caption text-muted-foreground">
        <tr className="border-b">
          <th scope="col" className="w-8 py-1.5 pl-4">
            <Checkbox
              aria-label="Check all"
              checked={
                checkedCount === candidates.length
                  ? true
                  : checkedCount === 0
                    ? false
                    : "indeterminate"
              }
              onCheckedChange={(checked) => {
                onCheck(all, checked === true);
              }}
            />
          </th>
          <SortHeader label="Folder" value="name" className="w-1/2 px-2" {...sorting} />
          <SortHeader label="Size" value="size" align="right" className="px-2" {...sorting} />
          <SortHeader label="Activity" value="activity" className="px-2" {...sorting} />
          <th scope="col" className="px-4 py-1.5">
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {candidates.map((candidate) => (
          <tr key={candidate.key} className="border-b last:border-b-0">
            <td className="py-1.5 pl-4">
              <Checkbox
                aria-label={`Clean up ${candidate.project.name}/${candidate.path}`}
                checked={!unchecked.has(candidate.key)}
                onCheckedChange={(checked) => {
                  onCheck([candidate.key], checked === true);
                }}
              />
            </td>
            <th scope="row" className="max-w-0 px-2 py-1.5 text-left font-normal">
              <div className="truncate">
                <span className="font-medium">{candidate.project.name}</span>
                <span className="text-muted-foreground"> / </span>
                <span className="font-mono">{candidate.path}</span>
              </div>
              <div className="truncate text-caption text-muted-foreground">
                {candidate.project.path}
              </div>
            </th>
            <td className="px-2 py-1.5 text-right tabular-nums">{formatBytes(candidate.bytes)}</td>
            <td className="px-2 py-1.5 text-muted-foreground">{STATUS_LABELS[candidate.status]}</td>
            <td className="px-4 py-1.5 text-right">
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Show ${candidate.project.name}/${candidate.path}`}
                title="Show the folder"
                onClick={() => {
                  onReveal(candidate);
                }}
              >
                <FolderOpen aria-hidden />
              </Button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
