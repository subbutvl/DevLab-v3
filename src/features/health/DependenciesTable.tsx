import { Link } from "@tanstack/react-router";
import { FlagBadge } from "@/components/common/FlagBadge";
import { Button } from "@/components/ui/button";
import type {
  DependencyRow,
  DependencySort,
  RuntimeRow,
  RuntimeState,
} from "@/core/health/dependencies";
import type { Severity } from "@/core/providers/types";
import type { Project } from "@/core/types";
import { cn } from "@/lib/utils";
import { formatDate, formatRelativeTime } from "@/lib/utils/format";
import { SEVERITY_LABELS } from "./dependencyLabels";
import { SortHeader } from "./SortHeader";

export interface DependenciesTableProps {
  /** Already sorted and filtered. */
  rows: readonly DependencyRow<Project>[];
  sort: DependencySort;
  descending: boolean;
  onSort: (sort: DependencySort) => void;
  selected: ReadonlySet<string>;
  onSelect: (projectId: string, selected: boolean) => void;
  onSelectAll: (selected: boolean) => void;
  onDetails: (row: DependencyRow<Project>) => void;
  /** Checks are running, so the selection can't change. */
  busy: boolean;
}

const RUNTIME_TEXT: Record<RuntimeState, string> = {
  ended: "text-rose-700 dark:text-rose-400",
  ending: "text-amber-700 dark:text-amber-400",
  supported: "",
  unknown: "text-muted-foreground",
};

function runtimeText(runtime: RuntimeRow): string {
  const date = runtime.supportEnds === null ? null : formatDate(runtime.supportEnds);
  switch (runtime.state) {
    case "ended":
      return `${runtime.label}: support ended ${date ?? ""}`;
    case "ending":
      return `${runtime.label}: support ends ${date ?? ""}`;
    case "supported":
      return `${runtime.label}: supported until ${date ?? ""}`;
    case "unknown":
      return `${runtime.label}: unknown`;
  }
}

function Runtimes({ runtimes }: { runtimes: readonly RuntimeRow[] }) {
  if (runtimes.length === 0) return <span className="text-muted-foreground">–</span>;
  return (
    <ul className="flex flex-col gap-0.5">
      {runtimes.map((runtime) => (
        <li key={runtime.label} className={RUNTIME_TEXT[runtime.state]}>
          {runtimeText(runtime)}
        </li>
      ))}
    </ul>
  );
}

/** What the last checks found, or why the project can't be checked. */
function Packages({ row }: { row: DependencyRow<Project> }) {
  if (!row.checkable) {
    const reasons = [...new Set(row.stacks.map((stack) => stack.unsupported ?? ""))];
    return <span className="text-muted-foreground">{reasons.filter(Boolean).join(" ")}</span>;
  }
  if (row.checkedAt === null) return <span className="text-muted-foreground">Not checked</span>;
  if (row.failed > 0) {
    return (
      <span className="text-amber-700 dark:text-amber-400">
        {row.failed === 1 ? "The check failed" : `${String(row.failed)} checks failed`}
      </span>
    );
  }
  if (row.worst !== null) {
    return (
      <span className={cn(SEVERE.has(row.worst) && "text-rose-700 dark:text-rose-400")}>
        Worst: {SEVERITY_LABELS[row.worst].toLowerCase()}
      </span>
    );
  }
  if (row.outdated === null) return <span className="text-muted-foreground">Partly checked</span>;
  return <span className="text-muted-foreground">Nothing found</span>;
}

const SEVERE: ReadonlySet<Severity> = new Set(["high", "critical"]);

/** Each project with its runtimes and what its last check found. */
export function DependenciesTable(props: DependenciesTableProps) {
  const { rows, selected, onSelect, onSelectAll, onDetails, busy } = props;
  const sorting = { sort: props.sort, descending: props.descending, onSort: props.onSort };
  const checkable = rows.filter((row) => row.checkable);
  const allSelected =
    checkable.length > 0 && checkable.every((row) => selected.has(row.project.id));
  return (
    <table className="w-full text-small">
      <caption className="sr-only">Dependencies of each project</caption>
      <thead className="sticky top-0 z-10 bg-background text-left text-caption text-muted-foreground">
        <tr className="border-b">
          <th scope="col" className="w-8 py-1.5 pl-4">
            <input
              type="checkbox"
              aria-label="Select all projects that can be checked"
              className="accent-primary"
              checked={allSelected}
              disabled={busy || checkable.length === 0}
              onChange={(event) => {
                onSelectAll(event.target.checked);
              }}
            />
          </th>
          <SortHeader label="Project" value="name" className="w-1/4 px-2" {...sorting} />
          <th scope="col" className="px-2 py-1.5 font-medium">
            Runtime
          </th>
          <th scope="col" className="px-2 py-1.5 font-medium">
            Packages
          </th>
          <SortHeader
            label="Outdated"
            value="outdated"
            align="right"
            className="px-2"
            {...sorting}
          />
          <SortHeader
            label="Vulnerable"
            value="vulnerable"
            align="right"
            className="px-2"
            {...sorting}
          />
          <SortHeader label="Checked" value="checked" className="px-2" {...sorting} />
          <th scope="col" className="px-4 py-1.5">
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const { project } = row;
          return (
            <tr key={project.id} className="border-b align-top last:border-b-0">
              <td className="py-1.5 pl-4">
                {row.checkable ? (
                  <input
                    type="checkbox"
                    aria-label={`Select ${project.name}`}
                    className="accent-primary"
                    checked={selected.has(project.id)}
                    disabled={busy}
                    onChange={(event) => {
                      onSelect(project.id, event.target.checked);
                    }}
                  />
                ) : null}
              </td>
              <th scope="row" className="max-w-0 px-2 py-1.5 text-left font-normal">
                <Link
                  to="/projects/$projectId"
                  params={{ projectId: project.id }}
                  className="block truncate rounded-sm font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {project.name}
                </Link>
                <div className="truncate text-caption text-muted-foreground">{project.path}</div>
              </th>
              <td className="px-2 py-1.5">
                <Runtimes runtimes={row.runtimes} />
              </td>
              <td className="px-2 py-1.5">
                <Packages row={row} />
              </td>
              <td className="px-2 py-1.5 text-right tabular-nums">{row.outdated ?? "–"}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{row.vulnerable ?? "–"}</td>
              <td className="px-2 py-1.5 whitespace-nowrap">
                {row.checkedAt === null ? (
                  <span className="text-muted-foreground">Never</span>
                ) : (
                  <span className="inline-flex items-center gap-2">
                    {formatRelativeTime(row.checkedAt)}
                    {row.old ? (
                      <FlagBadge
                        label="Old"
                        tone="warning"
                        description="Older than 7 days, or than the last scan. Check again for current results."
                      />
                    ) : null}
                  </span>
                )}
              </td>
              <td className="px-4 py-1.5 text-right">
                {row.checkedAt === null ? null : (
                  <Button
                    variant="ghost"
                    size="xs"
                    aria-label={`Show the packages of ${project.name}`}
                    onClick={() => {
                      onDetails(row);
                    }}
                  >
                    Packages…
                  </Button>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
