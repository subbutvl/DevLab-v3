import { SearchX } from "lucide-react";
import { useCallback, useDeferredValue, useMemo, useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/common/EmptyState";
import { Button } from "@/components/ui/button";
import { statusFor, type StatusThresholds } from "@/core/activity/status";
import {
  ALL_PROJECTS,
  filterOptions,
  filterProjects,
  PROJECT_COLUMNS,
  sortProjects,
  type ProjectView,
  type StatusOf,
} from "@/core/projects/view";
import type { Project } from "@/core/types";
import type { ScanRootWithCount } from "@/db/scanRoots";
import type { WorkspaceWithCount } from "@/db/workspaces";
import { OpenWithDialog, useLauncher } from "@/features/launch";
import { useDates } from "@/features/preferences";
import { useNow } from "@/lib/hooks/useNow";
import { pluralize } from "@/lib/utils/format";
import { toastError } from "@/lib/utils/toast";
import { MoveProjectsDialog } from "./MoveProjectsDialog";
import type { ProjectActions } from "./ProjectMenuItems";
import { ProjectsToolbar } from "./ProjectsToolbar";
import { ProjectTable } from "./ProjectTable";
import {
  useMoveProjects,
  useRefreshProject,
  useRemoveProjects,
  useSetProjectEditor,
} from "./queries";
import { RemoveProjectsDialog } from "./RemoveProjectsDialog";
import { SelectionBar } from "./SelectionBar";

export interface ProjectsDashboardProps {
  /** ALL_PROJECTS or a workspace id. Give each scope its own `key` to reset its state. */
  scope: string;
  /** The projects in this scope. Never empty. */
  projects: Project[];
  workspaces: WorkspaceWithCount[];
  roots: ScanRootWithCount[];
  view: ProjectView;
  onViewChange: (changes: Partial<ProjectView>) => void;
  thresholds: StatusThresholds;
  /** Without git, the Git column and the uncommitted-changes filter are hidden. */
  gitInstalled: boolean;
}

export function ProjectsDashboard(props: ProjectsDashboardProps) {
  const { scope, projects, workspaces, roots, view, onViewChange } = props;
  const { thresholds, gitInstalled } = props;
  const now = useNow();
  const refresh = useRefreshProject();
  const launcher = useLauncher();
  const setEditor = useSetProjectEditor();
  const formatDate = useDates();
  const move = useMoveProjects();
  const remove = useRemoveProjects();
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search); // keeps typing smooth on long lists
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [dialog, setDialog] = useState<{ kind: "move" | "remove"; projects: Project[] } | null>(
    null,
  );
  const closeDialog = () => {
    setDialog(null);
  };
  const [openWith, setOpenWith] = useState<Project | null>(null);

  const workspacesById = useMemo(() => new Map(workspaces.map((w) => [w.id, w])), [workspaces]);
  const rootPaths = useMemo(() => new Map(roots.map((root) => [root.id, root.path])), [roots]);
  const statusOf = useCallback<StatusOf>(
    (project) => statusFor(project.lastActivityAt, thresholds, now),
    [thresholds, now],
  );
  const options = useMemo(() => filterOptions(projects, statusOf), [projects, statusOf]);
  const columns = useMemo(
    () =>
      PROJECT_COLUMNS.filter((id) => {
        if (id === "workspace") return scope === ALL_PROJECTS;
        return id !== "git" || gitInstalled;
      }),
    [scope, gitInstalled],
  );
  const visibleColumns = useMemo(
    () => columns.filter((id) => id === "name" || !view.hiddenColumns.includes(id)),
    [columns, view.hiddenColumns],
  );
  const dirtyOnly = view.dirtyOnly && gitInstalled;
  const shown = useMemo(
    () =>
      sortProjects(
        filterProjects(
          projects,
          {
            search: deferredSearch,
            stacks: view.stacks,
            frameworks: view.frameworks,
            statuses: view.statuses,
            dirtyOnly,
          },
          statusOf,
        ),
        view.sort,
        new Map(workspaces.map((workspace) => [workspace.id, workspace.name])),
        statusOf,
      ),
    [projects, deferredSearch, view, dirtyOnly, workspaces, statusOf],
  );
  // Actions never reach selected projects that the filters currently hide.
  const selectedShown = shown.filter((project) => selected.has(project.id));

  const isFiltered =
    search !== "" ||
    view.stacks.length + view.frameworks.length + view.statuses.length > 0 ||
    dirtyOnly;
  const resetFilters = () => {
    setSearch("");
    onViewChange({ stacks: [], frameworks: [], statuses: [], dirtyOnly: false });
  };

  const deselect = (ids: readonly string[]) => {
    setSelected((current) => new Set([...current].filter((id) => !ids.includes(id))));
  };

  const actions: ProjectActions = {
    editorLabel: (project) => `Open in ${launcher.editorFor(project)?.label ?? "editor"}`,
    terminalLabel: `Open in ${launcher.terminal?.label ?? "terminal"}`,
    // Not passed directly: its second parameter would override the editor.
    openEditor: (project) => {
      launcher.openEditor(project);
    },
    openWith: setOpenWith,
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
    refresh: refresh.start,
    move: (targets) => {
      setDialog({ kind: "move", projects: targets });
    },
    remove: (targets) => {
      setDialog({ kind: "remove", projects: targets });
    },
  };

  const confirmMove = (targets: Project[], workspace: WorkspaceWithCount) => {
    const ids = targets.map((project) => project.id);
    closeDialog();
    deselect(ids);
    move.mutate(
      { ids, workspaceId: workspace.id },
      {
        onSuccess: () =>
          toast.success(`Moved ${pluralize(ids.length, "project")} to ${workspace.name}`),
      },
    );
  };

  const confirmRemove = (targets: Project[]) => {
    const ids = targets.map((project) => project.id);
    closeDialog();
    deselect(ids);
    remove.mutate(
      { ids },
      {
        onSuccess: () => toast.success(`Removed ${pluralize(ids.length, "project")} from DevLab`),
      },
    );
  };

  return (
    <>
      <ProjectsToolbar
        search={search}
        onSearchChange={setSearch}
        view={view}
        onViewChange={onViewChange}
        options={options}
        columns={columns}
        showDirtyFilter={gitInstalled}
        isFiltered={isFiltered}
        onReset={resetFilters}
      />

      {selectedShown.length > 0 ? (
        <SelectionBar
          count={selectedShown.length}
          onMove={() => {
            actions.move(selectedShown);
          }}
          onRemove={() => {
            actions.remove(selectedShown);
          }}
          onClear={() => {
            setSelected(new Set());
          }}
        />
      ) : null}

      {shown.length === 0 ? (
        <EmptyState
          icon={SearchX}
          title="No matching projects"
          hint="No projects match the search and filters."
          action={<Button onClick={resetFilters}>Clear filters</Button>}
        />
      ) : (
        <ProjectTable
          projects={shown}
          workspaces={workspacesById}
          rootPaths={rootPaths}
          statusOf={statusOf}
          formatDate={formatDate}
          refreshing={refresh.refreshing}
          visibleColumns={visibleColumns}
          sort={view.sort}
          onSortBy={(key) => {
            const desc = view.sort.key === key ? !view.sort.desc : key === "activity";
            onViewChange({ sort: { key, desc } });
          }}
          selected={selected}
          onSelectedChange={setSelected}
          actions={actions}
        />
      )}

      {openWith ? (
        <OpenWithDialog
          project={openWith}
          onClose={() => {
            setOpenWith(null);
          }}
          onConfirm={(editorId) => {
            setOpenWith(null);
            if (editorId !== openWith.editorId) setEditor.mutate({ id: openWith.id, editorId });
            launcher.openEditor({ ...openWith, editorId });
          }}
        />
      ) : null}
      {dialog?.kind === "move" ? (
        <MoveProjectsDialog
          projects={dialog.projects}
          workspaces={workspaces}
          onClose={closeDialog}
          onConfirm={(workspace) => {
            confirmMove(dialog.projects, workspace);
          }}
        />
      ) : null}
      {dialog?.kind === "remove" ? (
        <RemoveProjectsDialog
          projects={dialog.projects}
          onClose={closeDialog}
          onConfirm={() => {
            confirmRemove(dialog.projects);
          }}
        />
      ) : null}
    </>
  );
}
