import { Link } from "@tanstack/react-router";
import { ArrowLeft, FolderX } from "lucide-react";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { PageHeader } from "@/components/common/PageHeader";
import { Button } from "@/components/ui/button";
import { useActivitySettings } from "@/features/activity";
import type { GitView } from "@/features/git";
import { useWorkspaces } from "@/features/workspaces";
import type { DetailTab } from "./detail/DetailTabs";
import { ProjectDetail } from "./detail/ProjectDetail";
import { useProjects } from "./queries";

export interface ProjectDetailPageProps {
  projectId: string;
  tab: DetailTab;
  gitView: GitView;
  /** The open file in the Files tab. */
  file: string | null;
  startEditing: boolean;
}

/** Loads one project from the list, so it shows the same data as the dashboard. */
export function ProjectDetailPage(props: ProjectDetailPageProps) {
  const { projectId, tab, gitView, file, startEditing } = props;
  const projects = useProjects();
  const workspaces = useWorkspaces();
  const { settings } = useActivitySettings();
  const failed = [projects, workspaces].find((query) => query.isError);

  if (failed?.error) {
    return (
      <>
        <PageHeader title="Project" />
        <ErrorPanel
          title="Couldn't load the project"
          error={failed.error}
          onRetry={() => void failed.refetch()}
        />
      </>
    );
  }
  if (!projects.data || !workspaces.data) {
    return (
      <>
        <PageHeader title="Project" />
        <div role="status" aria-label="Loading the project" className="p-4">
          <div className="h-40 w-80 animate-pulse rounded-lg bg-muted" />
        </div>
      </>
    );
  }

  const project = projects.data.find((item) => item.id === projectId);
  if (project) {
    return (
      <ProjectDetail
        key={project.id}
        project={project}
        tab={tab}
        gitView={gitView}
        file={file}
        startEditing={startEditing}
        workspaces={workspaces.data}
        thresholds={settings.thresholds}
      />
    );
  }
  return (
    <>
      <PageHeader title="Project" />
      <div className="min-h-0 flex-1 overflow-auto">
        <EmptyState
          icon={FolderX}
          title="Project not found"
          hint="It may have been removed from DevLab."
          action={
            <Button variant="outline" asChild>
              <Link to="/projects">
                <ArrowLeft aria-hidden />
                Back to projects
              </Link>
            </Button>
          }
        />
      </div>
    </>
  );
}
