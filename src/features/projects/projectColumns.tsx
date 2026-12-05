import { columnVisibilityFeature, createColumnHelper, tableFeatures } from "@tanstack/react-table";
import { Pin } from "lucide-react";
import { GitIndicator } from "@/components/common/GitIndicator";
import { StackIcons } from "@/components/common/StackIcons";
import { StatusBadge } from "@/components/common/StatusBadge";
import { TagChip } from "@/components/common/TagChip";
import { WorkspaceDot } from "@/components/common/WorkspaceDot";
import { relativeTo } from "@/core/paths";
import { primaryFramework, type ProjectColumnId, type StatusOf } from "@/core/projects/view";
import type { Project } from "@/core/types";
import type { WorkspaceWithCount } from "@/db/workspaces";
import { formatDateTime } from "@/lib/utils/format";
import { FlagBadge } from "@/components/common/FlagBadge";

/** Sorting and filtering live in core/projects/view.ts; the table only handles columns. */
export const projectTableFeatures = tableFeatures({ columnVisibilityFeature });

export const COLUMN_LABELS: Record<ProjectColumnId, string> = {
  favorite: "Favorite",
  name: "Name",
  stacks: "Stacks",
  framework: "Framework",
  git: "Git",
  activity: "Activity",
  status: "Status",
  workspace: "Workspace",
  artifacts: "Artifacts",
  tags: "Tags",
  path: "Path",
};

/** Minimum width in px, and the share of the leftover width. */
export const COLUMN_WIDTHS: Record<ProjectColumnId, { min: number; grow: number }> = {
  favorite: { min: 32, grow: 0 },
  name: { min: 200, grow: 3 },
  stacks: { min: 96, grow: 0 },
  framework: { min: 120, grow: 1 },
  git: { min: 144, grow: 1 },
  activity: { min: 96, grow: 0 },
  status: { min: 96, grow: 0 },
  workspace: { min: 110, grow: 1 },
  artifacts: { min: 160, grow: 1 },
  tags: { min: 160, grow: 1 },
  path: { min: 200, grow: 2 },
};

/** Tags shown before the rest collapse into "+n". */
const MAX_TAGS = 2;

const helper = createColumnHelper<typeof projectTableFeatures, Project>();

export interface ProjectColumnsInput {
  workspaces: ReadonlyMap<string, WorkspaceWithCount>;
  /** Scan root id → path, for relative paths. */
  rootPaths: ReadonlyMap<string, string>;
  statusOf: StatusOf;
  /** Shows a date the way the user chose. */
  formatDate: (iso: string | null) => string;
}

export function createProjectColumns({
  workspaces,
  rootPaths,
  statusOf,
  formatDate,
}: ProjectColumnsInput) {
  return helper.columns([
    // Drawn by the table: the button has to know if its row is in the tab order.
    helper.display({ id: "favorite", cell: () => null }),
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
              {project.archive ? (
                <FlagBadge label="Archived" tone="neutral" />
              ) : project.missing ? (
                <FlagBadge label="Missing" tone="warning" />
              ) : null}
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
      id: "git",
      cell: ({ row }) => <GitIndicator project={row.original} />,
    }),
    helper.display({
      id: "activity",
      cell: ({ row: { original: project } }) => (
        <span
          className="truncate text-muted-foreground tabular-nums"
          title={
            project.lastActivityAt === null
              ? "Not checked yet"
              : `${formatDateTime(project.lastActivityAt)} (from ${project.activitySource ?? "files"})`
          }
        >
          {formatDate(project.lastActivityAt)}
        </span>
      ),
    }),
    helper.display({
      id: "status",
      cell: ({ row }) => {
        const status = statusOf(row.original);
        return status ? <StatusBadge status={status} /> : "—";
      },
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
      id: "tags",
      cell: ({ row: { original: project } }) =>
        project.tags.length === 0 ? (
          "—"
        ) : (
          <span className="flex min-w-0 items-center gap-1" title={project.tags.join(", ")}>
            {project.tags.slice(0, MAX_TAGS).map((tag) => (
              <TagChip key={tag} tag={tag} />
            ))}
            {project.tags.length > MAX_TAGS ? (
              <span className="text-caption text-muted-foreground">
                +{project.tags.length - MAX_TAGS}
              </span>
            ) : null}
          </span>
        ),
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
