import { useNavigate } from "@tanstack/react-router";
import { FolderPlus, FolderSearch, Layers, Plus, RotateCcw } from "lucide-react";
import { useMemo, useState } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { PageHeader } from "@/components/common/PageHeader";
import { Button } from "@/components/ui/button";
import { projectsInScope } from "@/core/projects/view";
import { GitMissingBanner, useActivitySettings, useGitVersion } from "@/features/activity";
import { AddProjectsDialog, useScanRoots } from "@/features/scan-import";
import { useDates } from "@/features/preferences";
import { useActiveWorkspace, useWorkspaces } from "@/features/workspaces";
import { useScanStore } from "@/lib/stores/scan";
import { cn } from "@/lib/utils";
import { pluralize } from "@/lib/utils/format";
import { ProjectsDashboard } from "./ProjectsDashboard";
import { useProjects, useProjectView } from "./queries";

/** The projects dashboard (SPEC-phase-1.md §4). */
export function ProjectsPage() {
  const navigate = useNavigate();
  const { active, workspace, isPending: scopePending } = useActiveWorkspace();
  const workspaces = useWorkspaces();
  const projects = useProjects();
  const roots = useScanRoots();
  const { query: view, update: updateView } = useProjectView(active);
  const { settings } = useActivitySettings();
  const gitVersion = useGitVersion();
  const formatDate = useDates();
  const scanRunning = useScanStore((state) => state.activity !== null);
  const requestRescan = useScanStore((state) => state.requestRescan);
  const [adding, setAdding] = useState(false);

  const inScope = useMemo(
    () => (projects.data ? projectsInScope(projects.data, active) : []),
    [projects.data, active],
  );
  const lastScan = (roots.data ?? [])
    .map((root) => root.lastScannedAt)
    .reduce((latest, at) => (at !== null && (latest === null || at > latest) ? at : latest), null);

  const openAdd = () => {
    setAdding(true);
  };

  let content: React.ReactNode;
  if (projects.isError) {
    content = (
      <ErrorPanel
        title="Couldn't load projects"
        error={projects.error}
        onRetry={() => void projects.refetch()}
      />
    );
  } else if (workspaces.isError) {
    content = (
      <ErrorPanel
        title="Couldn't load workspaces"
        error={workspaces.error}
        onRetry={() => void workspaces.refetch()}
      />
    );
  } else if (view.isError) {
    content = (
      <ErrorPanel
        title="Couldn't load this view"
        error={view.error}
        onRetry={() => void view.refetch()}
      />
    );
  } else if (scopePending || !projects.data || !workspaces.data || !view.data) {
    content = <LoadingRows />;
  } else if (projects.data.length === 0) {
    content = (
      <EmptyState
        icon={FolderSearch}
        title="No projects yet"
        hint="Add folders to get started. DevLab scans them and lists the projects it finds."
        action={
          <Button size="md" onClick={openAdd}>
            <FolderPlus aria-hidden />
            Add folders
          </Button>
        }
      />
    );
  } else if (inScope.length === 0) {
    content = (
      <EmptyState
        icon={Layers}
        title="This workspace is empty"
        hint="Move projects here from another workspace, or add projects."
        action={<Button onClick={openAdd}>Add projects</Button>}
      />
    );
  } else {
    content = (
      <ProjectsDashboard
        key={active}
        scope={active}
        projects={inScope}
        workspaces={workspaces.data}
        roots={roots.data ?? []}
        view={view.data}
        onViewChange={updateView}
        thresholds={settings.thresholds}
        gitInstalled={gitVersion.data !== null}
      />
    );
  }

  return (
    <>
      <PageHeader
        title={workspace?.name ?? "All projects"}
        meta={
          projects.data
            ? [
                pluralize(inScope.length, "project"),
                lastScan ? `scanned ${formatDate(lastScan)}` : null,
              ]
                .filter(Boolean)
                .join(" · ")
            : undefined
        }
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => {
                void navigate({ to: "/projects/new" });
              }}
            >
              <Plus aria-hidden />
              New project…
            </Button>
            <Button variant="outline" disabled={scanRunning} onClick={openAdd}>
              <FolderPlus aria-hidden />
              Add projects
            </Button>
            <Button
              disabled={scanRunning || !roots.data || roots.data.length === 0}
              onClick={requestRescan}
            >
              <RotateCcw className={cn(scanRunning && "animate-spin")} aria-hidden />
              Rescan
            </Button>
          </>
        }
      />
      <GitMissingBanner />
      <div className="flex min-h-0 flex-1 flex-col">{content}</div>
      {adding ? (
        <AddProjectsDialog
          onClose={() => {
            setAdding(false);
          }}
        />
      ) : null}
    </>
  );
}

/** First load only. */
function LoadingRows() {
  return (
    <div role="status" aria-label="Loading projects" className="flex flex-col gap-2 p-4">
      {Array.from({ length: 6 }, (_, index) => (
        <div key={index} className="h-7 animate-pulse rounded-md bg-muted" />
      ))}
    </div>
  );
}
