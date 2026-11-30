import { columnVisibilityFeature, createColumnHelper, tableFeatures } from "@tanstack/react-table";
import { Pin } from "lucide-react";
import { StackIcons } from "@/components/common/StackIcons";
import { WorkspaceDot } from "@/components/common/WorkspaceDot";
import { relativeTo } from "@/core/paths";
import { primaryFramework, type ProjectColumnId } from "@/core/projects/view";
import type { Project } from "@/core/types";
import type { WorkspaceWithCount } from "@/db/workspaces";
import { formatDateTime, formatRelativeTime } from "@/lib/utils/format";
import { FlagBadge } from "./FlagBadge";

/** Sorting and filtering live in core/projects/view.ts; the table only handles columns. */
export const projectTableFeatures = tableFeatures({ columnVisibilityFeature });

export const COLUMN_LABELS: Record<ProjectColumnId, string> = {
  name: "Name",
  stacks: "Stacks",
  framework: "Framework",
  modified: "Modified",
  workspace: "Workspace",
  artifacts: "Artifacts",
  path: "Path",
};

/** Minimum width in px, and the share of the leftover width. */
export const COLUMN_WIDTHS: Record<ProjectColumnId, { min: number; grow: number }> = {
  name: { min: 240, grow: 3 },
  stacks: { min: 96, grow: 0 },
  framework: { min: 120, grow: 1 },
  modified: { min: 96, grow: 0 },
  workspace: { min: 120, grow: 1 },
  artifacts: { min: 160, grow: 1 },
  path: { min: 200, grow: 2 },
};

const helper = createColumnHelper<typeof projectTableFeatures, Project>();

export interface ProjectColumnsInput {
  workspaces: ReadonlyMap<string, WorkspaceWithCount>;
  /** Scan root id → path, for relative paths. */
  rootPaths: ReadonlyMap<string, string>;
}

export function createProjectColumns({ workspaces, rootPaths }: ProjectColumnsInput) {
  return helper.columns([
    helper.display({
      id: "name",
      cell: ({ row: { original: project } }) => {
        const detail =
          project.description || project.stacks.find((s) => s.manifestName)?.manifestName;
        return (
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 leading-4">
              <span className="truncate font-mono" title={project.name}>
                {project.name}
              </span>
              {project.pinned ? (
                <Pin role="img" aria-label="Pinned" className="size-3 shrink-0" />
              ) : null}
              {project.isNew ? <FlagBadge label="New" tone="info" /> : null}
              {project.missing ? <FlagBadge label="Missing" tone="warning" /> : null}
            </div>
            {detail ? (
              <div
                className="truncate text-caption leading-[14px] text-muted-foreground"
                title={detail}
              >
                {detail}
              </div>
            ) : null}
          </div>
        );
      },
    }),
    helper.display({
      id: "stacks",
      cell: ({ row }) => <StackIcons stacks={row.original.stacks} />,
    }),
    helper.display({
      id: "framework",
      cell: ({ row }) => <span className="truncate">{primaryFramework(row.original) ?? "—"}</span>,
    }),
    helper.display({
      id: "modified",
      cell: ({ row }) => (
        <span
          className="truncate text-muted-foreground tabular-nums"
          title={formatDateTime(row.original.dirModifiedAt)}
        >
          {formatRelativeTime(row.original.dirModifiedAt)}
        </span>
      ),
    }),
    helper.display({
      id: "workspace",
      cell: ({ row }) => {
        const workspace = workspaces.get(row.original.workspaceId);
        return workspace ? (
          <span className="flex min-w-0 items-center gap-1.5">
            <WorkspaceDot color={workspace.color} />
            <span className="truncate">{workspace.name}</span>
          </span>
        ) : (
          "—"
        );
      },
    }),
    helper.display({
      id: "artifacts",
      cell: ({ row }) => {
        const paths = row.original.artifacts.map((artifact) => artifact.path);
        return (
          <span
            className="truncate font-mono text-caption text-muted-foreground"
            title={paths.join("\n")}
          >
            {paths.length > 0 ? paths.join(", ") : "—"}
          </span>
        );
      },
    }),
    helper.display({
      id: "path",
      cell: ({ row: { original: project } }) => {
        const root = project.rootId === null ? undefined : rootPaths.get(project.rootId);
        const relative = root === undefined ? null : relativeTo(project.path, root);
        return (
          <span
            className="truncate font-mono text-small text-muted-foreground"
            title={project.path}
          >
            {relative || project.path}
          </span>
        );
      },
    }),
  ]);
}
