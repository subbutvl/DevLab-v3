import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import type { Project } from "@/core/types";
import type { WorkspaceWithCount } from "@/db/workspaces";
import { OpenWithDialog, useLauncher } from "@/features/launch";
import { pluralize } from "@/lib/utils/format";
import { toastError } from "@/lib/utils/toast";
import { AddTagDialog } from "./AddTagDialog";
import {
  useAddTag,
  useMoveProjects,
  useRemoveProjects,
  useSetProjectEditor,
  useSetProjectFlag,
} from "./edits";
import { MoveProjectsDialog } from "./MoveProjectsDialog";
import type { ProjectActions } from "./ProjectMenuItems";
import { useRefreshProject } from "./queries";
import { RemoveProjectsDialog } from "./RemoveProjectsDialog";

type OpenDialog =
  | { kind: "move"; projects: Project[]; targetId?: string | undefined }
  | { kind: "remove" | "tag"; projects: Project[] }
  | { kind: "open-with"; project: Project };

export interface ProjectActionsOptions {
  workspaces: WorkspaceWithCount[];
  /** Called when a move or removal is confirmed, before it's saved. */
  onConfirmed?: (kind: "move" | "remove", ids: string[]) => void;
}

/** What can be done with projects, shared by the dashboard and the detail page. */
export function useProjectActions({ workspaces, onConfirmed }: ProjectActionsOptions): {
  actions: ProjectActions;
  /** Projects being refreshed. */
  refreshing: ReadonlySet<string>;
  /** Refreshes a project without saying that it worked. */
  refreshQuietly: (project: Project) => void;
  /** Render this: it's the dialog that is open, if any. */
  dialogs: ReactNode;
} {
  const launcher = useLauncher();
  const refresh = useRefreshProject();
  const move = useMoveProjects();
  const remove = useRemoveProjects();
  const setEditor = useSetProjectEditor();
  const setFlag = useSetProjectFlag();
  const addTag = useAddTag();
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const close = () => {
    setDialog(null);
  };
  const idsOf = (projects: Project[]) => projects.map((project) => project.id);

  const actions: ProjectActions = {
    editorLabel: (project) => `Open in ${launcher.editorFor(project)?.label ?? "editor"}`,
    terminalLabel: `Open in ${launcher.terminal?.label ?? "terminal"}`,
    // Not passed directly: its second parameter would override the editor.
    openEditor: (project) => {
      launcher.openEditor(project);
    },
    openWith: (project) => {
      setDialog({ kind: "open-with", project });
    },
    openTerminal: launcher.openTerminal,
    reveal: launcher.reveal,
    copyPath: (project) => {
      navigator.clipboard.writeText(project.path).then(
        () => toast.success("Path copied"),
        (error: unknown) => {
          toastError("Couldn't copy the path", error);
        },
      );
    },
    refresh: (project) => {
      refresh.start(project);
    },
    setFlag: (projects, flag, value) => {
      setFlag.mutate({ ids: idsOf(projects), flag, value });
    },
    addTag: (projects) => {
      setDialog({ kind: "tag", projects });
    },
    move: (projects, targetId) => {
      setDialog({ kind: "move", projects, targetId });
    },
    remove: (projects) => {
      setDialog({ kind: "remove", projects });
    },
  };

  const confirmMove = (projects: Project[], workspace: WorkspaceWithCount) => {
    const ids = idsOf(projects);
    close();
    onConfirmed?.("move", ids);
    move
      .mutateAsync({ ids, workspaceId: workspace.id })
      .then(() => toast.success(`Moved ${pluralize(ids.length, "project")} to ${workspace.name}`))
      .catch(() => undefined); // the edit already showed the error
  };

  const confirmRemove = (projects: Project[]) => {
    const ids = idsOf(projects);
    close();
    onConfirmed?.("remove", ids);
    // A promise, because the detail page is closed by the time this finishes.
    remove
      .mutateAsync({ ids })
      .then(() => toast.success(`Removed ${pluralize(ids.length, "project")} from DevLab`))
      .catch(() => undefined); // the edit already showed the error
  };

  const renderDialog = (): ReactNode => {
    switch (dialog?.kind) {
      case undefined:
        return null;
      case "open-with": {
        const { project } = dialog;
        return (
          <OpenWithDialog
            project={project}
            onClose={close}
            onConfirm={(editorId) => {
              close();
              if (editorId !== project.editorId) setEditor.mutate({ id: project.id, editorId });
              launcher.openEditor({ ...project, editorId });
            }}
          />
        );
      }
      case "tag":
        return (
          <AddTagDialog
            projects={dialog.projects}
            onClose={close}
            onConfirm={(tag) => {
              close();
              addTag.mutate({ ids: idsOf(dialog.projects), tag });
            }}
          />
        );
      case "move":
        return (
          <MoveProjectsDialog
            projects={dialog.projects}
            workspaces={workspaces}
            initialTargetId={dialog.targetId}
            onClose={close}
            onConfirm={(workspace) => {
              confirmMove(dialog.projects, workspace);
            }}
          />
        );
      case "remove":
        return (
          <RemoveProjectsDialog
            projects={dialog.projects}
            onClose={close}
            onConfirm={() => {
              confirmRemove(dialog.projects);
            }}
          />
        );
    }
  };

  return {
    actions,
    refreshing: refresh.refreshing,
    refreshQuietly: (project) => {
      refresh.start(project, { quiet: true });
    },
    dialogs: renderDialog(),
  };
}
