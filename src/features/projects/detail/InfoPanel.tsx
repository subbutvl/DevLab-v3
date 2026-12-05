import { CopyButton } from "@/components/common/CopyButton";
import type { Project } from "@/core/types";
import type { WorkspaceWithCount } from "@/db/workspaces";
import { useDates } from "@/features/preferences";
import { WorkspaceSelect } from "@/features/workspaces";
import { formatDateTime } from "@/lib/utils/format";
import { Fact, Panel } from "@/components/common/Panel";

export interface InfoPanelProps {
  project: Project;
  workspaces: WorkspaceWithCount[];
  /** Asks for confirmation first. */
  onMove: (workspaceId: string) => void;
}

export function InfoPanel({ project, workspaces, onMove }: InfoPanelProps) {
  const formatDate = useDates();
  const activity = project.lastActivityAt;

  return (
    <Panel title="Info">
      {project.description ? <p className="text-small">{project.description}</p> : null}
      <dl>
        <Fact label="Path">
          <span className="truncate font-mono" title={project.path}>
            {project.path}
          </span>
          <CopyButton label="Copy path" text={project.path} />
        </Fact>
        <Fact label="Activity">
          <span title={formatDateTime(activity)}>
            {activity === null
              ? "Not checked yet"
              : `${formatDate(activity)} (from ${project.activitySource ?? "files"})`}
          </span>
        </Fact>
        <Fact label="Added">
          <span title={formatDateTime(project.addedAt)}>{formatDate(project.addedAt)}</span>
        </Fact>
        <Fact label="Last scanned">
          <span title={formatDateTime(project.scannedAt)}>{formatDate(project.scannedAt)}</span>
        </Fact>
      </dl>
      <WorkspaceSelect
        label="Workspace"
        workspaces={workspaces}
        value={project.workspaceId}
        onChange={onMove}
      />
    </Panel>
  );
}
