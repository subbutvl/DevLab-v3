import { Link } from "@tanstack/react-router";
import { FolderPlus, FolderSearch, RotateCcw, TriangleAlert } from "lucide-react";
import { EmptyState } from "@/components/common/EmptyState";
import { PageHeader } from "@/components/common/PageHeader";
import { StackChips } from "@/components/common/StackChips";
import { Button } from "@/components/ui/button";
import type { Project } from "@/core/types";
import { formatDateTime, formatRelativeTime, pluralize } from "@/lib/utils/format";
import { useProjects } from "./queries";

function FlagBadge({ label, tone }: { label: string; tone: "info" | "warning" }) {
  return (
    <span
      className={
        tone === "info"
          ? "rounded bg-sky-500/15 px-1 py-px text-micro text-sky-600 uppercase dark:text-sky-400"
          : "rounded bg-amber-500/15 px-1 py-px text-micro text-amber-600 uppercase dark:text-amber-400"
      }
    >
      {label}
    </span>
  );
}

function ProjectRow({ project }: { project: Project }) {
  return (
    <tr className="h-9 border-b hover:bg-muted/60">
      <td className="max-w-80 px-4 py-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate font-mono">{project.name}</span>
          {project.isNew ? <FlagBadge label="New" tone="info" /> : null}
          {project.missing ? <FlagBadge label="Missing" tone="warning" /> : null}
        </div>
        {project.description ? (
          <div className="truncate text-small text-muted-foreground">{project.description}</div>
        ) : null}
      </td>
      <td className="px-2">
        <StackChips stacks={project.stacks} />
      </td>
      <td
        className="max-w-96 truncate px-2 font-mono text-small text-muted-foreground"
        title={project.path}
      >
        {project.path}
      </td>
      <td
        className="px-4 text-small whitespace-nowrap text-muted-foreground tabular-nums"
        title={formatDateTime(project.dirModifiedAt)}
      >
        {formatRelativeTime(project.dirModifiedAt)}
      </td>
    </tr>
  );
}

/**
 * Imported projects. M5 replaces this list with the full dashboard table (filters,
 * workspaces, sorting, row actions).
 */
export function ProjectsPage() {
  const projects = useProjects();
  const count = projects.data?.length ?? 0;

  return (
    <>
      <PageHeader title="Projects" meta={projects.data ? pluralize(count, "project") : undefined} />
      <div className="min-h-0 flex-1 overflow-auto">
        {projects.isPending ? (
          <p className="p-4 text-small text-muted-foreground">Loading projects…</p>
        ) : projects.isError ? (
          <div
            role="alert"
            className="m-4 flex items-center gap-3 rounded-md border border-destructive/40 bg-destructive/5 p-3"
          >
            <TriangleAlert className="size-4 shrink-0 text-destructive" aria-hidden />
            <p className="flex-1 text-small">Couldn't load projects: {projects.error.message}</p>
            <Button variant="outline" size="xs" onClick={() => void projects.refetch()}>
              <RotateCcw aria-hidden />
              Retry
            </Button>
          </div>
        ) : count === 0 ? (
          <EmptyState
            icon={FolderSearch}
            title="No projects yet"
            hint="Add folders to get started. DevLab scans them and lists the projects it finds."
            action={
              <Button size="md" asChild>
                <Link to="/onboarding">
                  <FolderPlus aria-hidden />
                  Add folders
                </Link>
              </Button>
            }
          />
        ) : (
          <table className="w-full text-body">
            <thead className="sticky top-0 bg-background/95 backdrop-blur">
              <tr className="h-8 border-b text-left text-caption tracking-[0.05em] text-muted-foreground uppercase">
                <th className="px-4 font-medium">Name</th>
                <th className="px-2 font-medium">Stacks</th>
                <th className="px-2 font-medium">Path</th>
                <th className="px-4 font-medium">Modified</th>
              </tr>
            </thead>
            <tbody>
              {projects.data.map((project) => (
                <ProjectRow key={project.id} project={project} />
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
