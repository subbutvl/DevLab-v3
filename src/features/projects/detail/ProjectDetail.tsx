import { useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useId } from "react";
import { statusFor, type StatusThresholds } from "@/core/activity/status";
import type { Project } from "@/core/types";
import type { WorkspaceWithCount } from "@/db/workspaces";
import { useWatchProject } from "@/features/desktop";
import { FilesTab } from "@/features/files";
import { ProjectHealth } from "@/features/health";
import { GitTab, type GitView } from "@/features/git";
import { useMarkOpened } from "@/features/launch";
import { ContextTab } from "@/features/library";
import { useNow } from "@/lib/hooks/useNow";
import { useDraftStore } from "@/lib/stores/draft";
import { whyUnavailable } from "../unavailable";
import { useProjectActions } from "../useProjectActions";
import { DetailHeader } from "./DetailHeader";
import { DetailTabs, type DetailTab } from "./DetailTabs";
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
  tab: DetailTab;
  gitView: GitView;
  /** The open file in the Files tab. */
  file: string | null;
  startEditing: boolean;
  workspaces: WorkspaceWithCount[];
  thresholds: StatusThresholds;
}

/** One project: its header, tabs and the open tab. */
export function ProjectDetail(props: ProjectDetailProps) {
  const { project, tab, gitView, file, startEditing, workspaces, thresholds } = props;
  const unsaved = useDraftStore((state) => state.draft?.projectId === project.id);
  const navigate = useNavigate();
  const now = useNow();
  const panelId = useId();
  const markOpened = useMarkOpened();
  useEffect(() => {
    markOpened(project.id);
  }, [markOpened, project.id]);

  // The tab and file are in the address, so going back works.
  const openFile = useCallback(
    (path: string | null, options: { replace?: boolean; edit?: boolean } = {}) => {
      void navigate({
        to: "/projects/$projectId",
        params: { projectId: project.id },
        search: {
          tab: "files",
          ...(path === null ? {} : { file: path }),
          ...(options.edit ? { edit: true } : {}),
        },
        replace: options.replace === true,
      });
    },
    [navigate, project.id],
  );
  const openTab = (next: DetailTab) => {
    void navigate({
      to: "/projects/$projectId",
      params: { projectId: project.id },
      search: next === "overview" ? {} : { tab: next },
    });
  };

  const { actions, refreshing, refreshQuietly, dialogs } = useProjectActions({
    workspaces,
    onConfirmed: (kind) => {
      if (kind === "remove") void navigate({ to: "/projects" });
    },
  });

  const unavailable = whyUnavailable(project);
  useWatchProject(unavailable === null ? project.path : null, () => {
    refreshQuietly(project);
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
      <DetailTabs active={tab} unsaved={unsaved} onChange={openTab} panelId={panelId} />
      {tab === "files" ? (
        <div
          id={panelId}
          role="tabpanel"
          aria-label="Files"
          className="flex min-h-0 flex-1 flex-col"
        >
          <FilesTab
            project={project}
            unavailable={unavailable}
            file={file}
            startEditing={startEditing}
            onOpenFile={openFile}
            editorLabel={actions.editorLabel(project)}
            onOpenEditor={() => {
              actions.openEditor(project);
            }}
          />
        </div>
      ) : tab === "git" ? (
        <div id={panelId} role="tabpanel" aria-label="Git" className="flex min-h-0 flex-1 flex-col">
          <GitTab
            project={project}
            unavailable={unavailable}
            view={gitView}
            onViewChange={(view) => {
              void navigate({
                to: "/projects/$projectId",
                params: { projectId: project.id },
                search: view === "history" ? { tab: "git", view } : { tab: "git" },
              });
            }}
            handOff={{
              editorLabel: actions.editorLabel(project),
              openEditor: () => {
                actions.openEditor(project);
              },
              terminalLabel: actions.terminalLabel,
              openTerminal: () => {
                actions.openTerminal(project);
              },
            }}
            onChanged={() => {
              refreshQuietly(project);
            }}
          />
        </div>
      ) : tab === "health" ? (
        <div
          id={panelId}
          role="tabpanel"
          aria-label="Health"
          className="flex min-h-0 flex-1 flex-col overflow-auto p-4"
        >
          <ProjectHealth project={project} unavailable={unavailable} />
        </div>
      ) : tab === "context" ? (
        <div
          id={panelId}
          role="tabpanel"
          aria-label="AI Context"
          className="flex min-h-0 flex-1 flex-col"
        >
          <ContextTab project={project} unavailable={unavailable} />
        </div>
      ) : (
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
            <ScriptsPanel stacks={project.stacks} />
            <DependenciesPanel stacks={project.stacks} />
            {/* Last: it gets taller when it has loaded, which would move what is below it. */}
            <ReadmePanel project={project} onOpenFile={openFile} />
          </div>
        </div>
      )}
      {dialogs}
    </>
  );
}
