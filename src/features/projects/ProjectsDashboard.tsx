import { useNavigate } from "@tanstack/react-router";
import { SearchX } from "lucide-react";
import { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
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
import { useDates } from "@/features/preferences";
import { useNow } from "@/lib/hooks/useNow";
import { useDashboardStore } from "@/lib/stores/dashboard";
import { ProjectsToolbar } from "./ProjectsToolbar";
import { ProjectTable } from "./ProjectTable";
import { SelectionBar } from "./SelectionBar";
import { useProjectActions } from "./useProjectActions";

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
  const navigate = useNavigate();
  const formatDate = useDates();
  // Coming back from a project's details restores the search and the focused row.
  const [returnTo] = useState(() => {
    const place = useDashboardStore.getState().returnTo;
    return place?.scope === scope ? place : null;
  });
  useEffect(() => {
    useDashboardStore.getState().setReturnTo(null);
  }, []);
  const [search, setSearch] = useState(returnTo?.search ?? "");
  const deferredSearch = useDeferredValue(search); // keeps typing smooth on long lists
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());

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
            favoritesOnly: view.favoritesOnly,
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

  const allFavorites = selectedShown.every((project) => project.favorite);

  const isFiltered =
    search !== "" ||
    view.stacks.length + view.frameworks.length + view.statuses.length > 0 ||
    dirtyOnly ||
    view.favoritesOnly;
  const resetFilters = () => {
    setSearch("");
    onViewChange({
      stacks: [],
      frameworks: [],
      statuses: [],
      dirtyOnly: false,
      favoritesOnly: false,
    });
  };

  const { actions, refreshing, dialogs } = useProjectActions({
    workspaces,
    onConfirmed: (_kind, ids) => {
      setSelected((current) => new Set([...current].filter((id) => !ids.includes(id))));
    },
  });

  const open = (project: Project) => {
    useDashboardStore.getState().setReturnTo({ scope, search, projectId: project.id });
    void navigate({ to: "/projects/$projectId", params: { projectId: project.id } });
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
          allFavorites={allFavorites}
          onFavorite={() => {
            actions.setFlag(selectedShown, "favorite", !allFavorites);
          }}
          onAddTag={() => {
            actions.addTag(selectedShown);
          }}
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
          refreshing={refreshing}
          visibleColumns={visibleColumns}
          sort={view.sort}
          onSortBy={(key) => {
            const desc = view.sort.key === key ? !view.sort.desc : key === "activity";
            onViewChange({ sort: { key, desc } });
          }}
          selected={selected}
          onSelectedChange={setSelected}
          actions={actions}
          onOpen={open}
          returnToId={returnTo?.projectId ?? null}
        />
      )}

      {dialogs}
    </>
  );
}
