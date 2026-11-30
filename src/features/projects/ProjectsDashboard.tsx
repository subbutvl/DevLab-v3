import { SearchX } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/common/EmptyState";
import { Button } from "@/components/ui/button";
import {
  ALL_PROJECTS,
  filterOptions,
  filterProjects,
  PROJECT_COLUMNS,
  sortProjects,
  type ProjectView,
} from "@/core/projects/view";
import type { Project } from "@/core/types";
import type { ScanRootWithCount } from "@/db/scanRoots";
import type { WorkspaceWithCount } from "@/db/workspaces";
import { pluralize } from "@/lib/utils/format";
import { toastError } from "@/lib/utils/toast";
import { MoveProjectsDialog } from "./MoveProjectsDialog";
import type { ProjectActions } from "./ProjectMenuItems";
import { ProjectsToolbar } from "./ProjectsToolbar";
import { ProjectTable } from "./ProjectTable";
import { useMoveProjects, useRemoveProjects } from "./queries";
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
}

export function ProjectsDashboard(props: ProjectsDashboardProps) {
  const { scope, projects, workspaces, roots, view, onViewChange } = props;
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

  const workspacesById = useMemo(() => new Map(workspaces.map((w) => [w.id, w])), [workspaces]);
  const rootPaths = useMemo(() => new Map(roots.map((root) => [root.id, root.path])), [roots]);
  const options = useMemo(() => filterOptions(projects), [projects]);
  const columns = useMemo(
    () => PROJECT_COLUMNS.filter((id) => id !== "workspace" || scope === ALL_PROJECTS),
    [scope],
  );
  const visibleColumns = useMemo(
    () => columns.filter((id) => id === "name" || !view.hiddenColumns.includes(id)),
    [columns, view.hiddenColumns],
  );
  const shown = useMemo(
    () =>
      sortProjects(
        filterProjects(projects, {
          search: deferredSearch,
          stacks: view.stacks,
          frameworks: view.frameworks,
        }),
        view.sort,
        new Map(workspaces.map((workspace) => [workspace.id, workspace.name])),
      ),
    [projects, deferredSearch, view.stacks, view.frameworks, view.sort, workspaces],
  );
  // Actions never reach selected projects that the filters currently hide.
  const selectedShown = shown.filter((project) => selected.has(project.id));

  const isFiltered = search !== "" || view.stacks.length > 0 || view.frameworks.length > 0;
  const resetFilters = () => {
    setSearch("");
    onViewChange({ stacks: [], frameworks: [] });
  };

  const deselect = (ids: readonly string[]) => {
    setSelected((current) => new Set([...current].filter((id) => !ids.includes(id))));
  };

  const actions: ProjectActions = {
    copyPath: (project) => {
      navigator.clipboard.writeText(project.path).then(
        () => toast.success("Path copied"),
        (error: unknown) => {
          toastError("Couldn't copy the path", error);
        },
      );
    },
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
          visibleColumns={visibleColumns}
          sort={view.sort}
          onSortBy={(key) => {
            const desc = view.sort.key === key ? !view.sort.desc : key === "modified";
            onViewChange({ sort: { key, desc } });
          }}
          selected={selected}
          onSelectedChange={setSelected}
          actions={actions}
        />
      )}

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
