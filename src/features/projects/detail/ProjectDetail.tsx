import { useNavigate } from "@tanstack/react-router";
import { useEffect, useId } from "react";
import { statusFor, type StatusThresholds } from "@/core/activity/status";
import type { Project } from "@/core/types";
import type { WorkspaceWithCount } from "@/db/workspaces";
import { useMarkOpened } from "@/features/launch";
import { useNow } from "@/lib/hooks/useNow";
import { useProjectActions } from "../useProjectActions";
import { DetailHeader } from "./DetailHeader";
import { DetailTabs } from "./DetailTabs";
import { GitPanel } from "./GitPanel";
import { InfoPanel } from "./InfoPanel";
import { DependenciesPanel, ScriptsPanel } from "./ManifestPanels";
import { NotesPanel } from "./NotesPanel";
import { ReadmePanel } from "./ReadmePanel";
import { StacksPanel } from "./StacksPanel";
import { TagsPanel } from "./TagsPanel";
import { UnavailableBanner } from "./UnavailableBanner";

export interface ProjectDetailProps {
  /** Give each project its own `key` to reset the page. */
  project: Project;
  workspaces: WorkspaceWithCount[];
  thresholds: StatusThresholds;
}

/** One project's Overview (SPEC-phase-1.md §5). */
export function ProjectDetail({ project, workspaces, thresholds }: ProjectDetailProps) {
  const navigate = useNavigate();
  const now = useNow();
  const panelId = useId();
  const markOpened = useMarkOpened();
  useEffect(() => {
    markOpened(project.id);
  }, [markOpened, project.id]);

  const { actions, refreshing, dialogs } = useProjectActions({
    workspaces,
    onConfirmed: (kind) => {
      if (kind === "remove") void navigate({ to: "/projects" });
    },
  });

  return (
    <>
      <DetailHeader
        project={project}
        status={statusFor(project.lastActivityAt, thresholds, now)}
        refreshing={refreshing.has(project.id)}
        actions={actions}
      />
      <UnavailableBanner
        project={project}
        onRemove={() => {
          actions.remove([project]);
        }}
      />
      <DetailTabs panelId={panelId} />
      <div
        id={panelId}
        role="tabpanel"
        aria-label="Overview"
        className="grid min-h-0 flex-1 grid-cols-[320px_minmax(0,1fr)] content-start gap-3 overflow-auto p-4"
      >
        <div className="flex min-w-0 flex-col gap-3">
          <InfoPanel
            project={project}
            workspaces={workspaces}
            onMove={(workspaceId) => {
              actions.move([project], workspaceId);
            }}
          />
          <GitPanel project={project} />
          <StacksPanel stacks={project.stacks} />
          <TagsPanel project={project} />
          <NotesPanel project={project} />
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          <ReadmePanel project={project} />
          <ScriptsPanel stacks={project.stacks} />
          <DependenciesPanel stacks={project.stacks} />
        </div>
      </div>
      {dialogs}
    </>
  );
}
