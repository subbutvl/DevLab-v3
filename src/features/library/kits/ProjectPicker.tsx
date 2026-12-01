import { SearchX } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { Input } from "@/components/ui/input";
import type { Project } from "@/core/types";
import { useProjects, whyUnavailable } from "@/features/projects";
import { LibraryLoading } from "../LibraryGate";
import { useRowList } from "../useRowList";

const ROW_HEIGHT = 40;
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export interface ProjectPickerProps {
  onSelect: (project: Project) => void;
}

/** Finds a project whose folder can be used. */
export function ProjectPicker({ onSelect }: ProjectPickerProps) {
  const projects = useProjects();
  const [query, setQuery] = useState("");
  const found = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return (projects.data ?? [])
      .filter((project) => {
        const text = `${project.name} ${project.path}`.toLowerCase();
        return whyUnavailable(project) === null && words.every((word) => text.includes(word));
      })
      .sort((a, b) => collator.compare(a.name, b.name) || collator.compare(a.path, b.path));
  }, [projects.data, query]);

  if (projects.isError) {
    return (
      <ErrorPanel
        title="Couldn't read the projects"
        error={projects.error}
        onRetry={() => void projects.refetch()}
      />
    );
  }
  if (!projects.data) return <LibraryLoading />;
  return (
    <>
      <div className="border-b p-2">
        <Input
          type="search"
          autoFocus
          aria-label="Search projects"
          placeholder="Choose a project: search names and folders"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
          }}
        />
      </div>
      {found.length > 0 ? (
        <ProjectList projects={found} onSelect={onSelect} />
      ) : (
        <EmptyState
          icon={SearchX}
          title="No project found"
          hint="Change the search, or import projects first."
        />
      )}
    </>
  );
}

function ProjectList({ projects, onSelect }: { projects: Project[] } & ProjectPickerProps) {
  const keys = useMemo(() => projects.map((project) => project.id), [projects]);
  const selectKey = useCallback(
    (key: string) => {
      const project = projects.find(({ id }) => id === key);
      if (project) onSelect(project);
    },
    [projects, onSelect],
  );
  const { scroller, virtualizer, active, handlers } = useRowList(keys, {
    rowHeight: ROW_HEIGHT,
    selected: null,
    onSelect: selectKey,
  });
  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
      <div
        role="grid"
        aria-label="Projects"
        aria-rowcount={projects.length}
        className="relative"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map(({ index, key, start }) => {
          const project = projects[index];
          return project ? (
            <div
              key={key}
              role="row"
              data-index={index}
              aria-rowindex={index + 1}
              tabIndex={index === active ? 0 : -1}
              style={{ transform: `translateY(${String(start)}px)` }}
              className="absolute inset-x-0 top-0 flex h-10 cursor-pointer items-center px-3 text-small outline-none hover:bg-muted/60 focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
              onFocus={() => {
                handlers.onFocus(project.id);
              }}
              onKeyDown={(event) => {
                handlers.onKeyDown(event, index);
              }}
              onClick={() => {
                handlers.onSelect(project.id);
              }}
            >
              <span role="gridcell" className="flex min-w-0 flex-1 flex-col">
                <span className="truncate">{project.name}</span>
                <span
                  className="truncate font-mono text-caption text-muted-foreground"
                  title={project.path}
                >
                  {project.path}
                </span>
              </span>
            </div>
          ) : null;
        })}
      </div>
    </div>
  );
}
