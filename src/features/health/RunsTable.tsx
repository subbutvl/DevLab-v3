import { Link } from "@tanstack/react-router";
import type { RunRow, StoredRun } from "@/core/health/runs";
import type { RunKind } from "@/core/providers/types";
import type { Project } from "@/core/types";
import { LastRun, RunActions } from "./RunCells";
import { RUN_KINDS } from "./runLabels";

export interface RunsTableProps {
  /** Already sorted and filtered. */
  rows: readonly RunRow<Project>[];
  /** Something runs, or trust is being asked for. */
  busy: boolean;
  onRun: (row: RunRow<Project>, kind: RunKind) => void;
  onTrust: (row: RunRow<Project>) => void;
  onOutput: (row: RunRow<Project>, run: StoredRun) => void;
}

/** Each project with its last build and test, and buttons to run them. */
export function RunsTable({ rows, busy, onRun, onTrust, onOutput }: RunsTableProps) {
  return (
    <table className="w-full text-small">
      <caption className="sr-only">Builds and tests of each project</caption>
      <thead className="sticky top-0 z-10 bg-background text-left text-caption text-muted-foreground">
        <tr className="border-b">
          <th scope="col" className="w-1/4 py-1.5 pr-2 pl-4 font-medium">
            Project
          </th>
          <th scope="col" className="px-2 py-1.5 font-medium">
            Last build
          </th>
          <th scope="col" className="px-2 py-1.5 font-medium">
            Last test
          </th>
          <th scope="col" className="px-4 py-1.5 text-right">
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const { project } = row;
          const where = row.stack && row.stack.root !== "" ? ` · ${row.stack.root}` : "";
          return (
            <tr key={project.id} className="border-b align-top last:border-b-0">
              <th scope="row" className="max-w-0 py-1.5 pr-2 pl-4 text-left font-normal">
                <Link
                  to="/projects/$projectId"
                  params={{ projectId: project.id }}
                  className="block truncate rounded-sm font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {project.name}
                </Link>
                <div className="truncate text-caption text-muted-foreground">
                  {project.path}
                  {where}
                </div>
              </th>
              {RUN_KINDS.map((kind) => (
                <td key={kind} className="px-2 py-1.5">
                  <LastRun row={row} kind={kind} onOutput={onOutput} />
                </td>
              ))}
              <td className="px-4 py-1.5 text-right whitespace-nowrap">
                <RunActions row={row} busy={busy} onRun={onRun} onTrust={onTrust} />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
