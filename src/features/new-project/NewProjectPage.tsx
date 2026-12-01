import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ArrowLeft, FolderPlus } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { PageHeader } from "@/components/common/PageHeader";
import { Button } from "@/components/ui/button";
import { DEFAULT_BASICS } from "@/core/projects/basics";
import type { Project } from "@/core/types";
import { NO_LIBRARY_CHOICES, type ApplySource } from "@/features/library";
import { useScanRoots } from "@/features/scan-import";
import { useActiveWorkspace, useWorkspaces } from "@/features/workspaces";
import { listTemplates, type NewProject } from "@/lib/ipc/scaffold";
import { queryKeys } from "@/lib/queryKeys";
import { CreationView } from "./CreationView";
import { KitStep } from "./KitStep";
import { NewProjectForm, type NewProjectFields } from "./NewProjectForm";

interface Creating {
  project: NewProject;
  workspaceId: string;
  source: ApplySource | null;
}

/** The new project, and the basic files that came from its tool. */
interface Created {
  project: Project;
  kept: string[];
}

/** Creates a project from a template (SPEC-phase-4.md §3 to §5). */
export function NewProjectPage() {
  const navigate = useNavigate();
  const templates = useQuery({
    queryKey: queryKeys.templates,
    queryFn: listTemplates,
    staleTime: Infinity, // they are part of the program
  });
  const roots = useScanRoots();
  const workspaces = useWorkspaces();
  const { workspace: active, isPending } = useActiveWorkspace();
  /** Kept, so that trying again doesn't start with an empty form. */
  const [fields, setFields] = useState<NewProjectFields | null>(null);
  const [creating, setCreating] = useState<Creating | null>(null);
  /** What to apply to the new project. */
  const [applying, setApplying] = useState<(Created & { source: ApplySource }) | null>(null);
  /** The project to open next. */
  const [opening, setOpening] = useState<string | null>(null);

  // Not before the kit preview: there, the message would cover "Apply…".
  const open = ({ project, kept }: Created) => {
    toast.success(
      `Created ${project.name}`,
      kept.length > 0 ? { description: `From its tool: ${kept.join(", ")}` } : undefined,
    );
    setOpening(project.id);
  };

  // Only after everything else is gone. The kit preview asks before its page is left, and
  // it would also ask right after the files were written.
  useEffect(() => {
    if (opening === null) return;
    void navigate({ to: "/projects/$projectId", params: { projectId: opening } });
  }, [navigate, opening]);

  let content: ReactNode;
  const failed = [templates, roots, workspaces].find((query) => query.isError);
  const [firstRoot] = roots.data ?? [];
  const firstWorkspace = active ?? workspaces.data?.[0];
  if (opening !== null) {
    content = null;
  } else if (applying) {
    content = (
      <KitStep
        project={applying.project}
        source={applying.source}
        onDone={() => {
          open(applying);
        }}
      />
    );
  } else if (creating) {
    content = (
      <CreationView
        project={creating.project}
        workspaceId={creating.workspaceId}
        onCreated={(project, kept) => {
          if (creating.source) setApplying({ project, kept, source: creating.source });
          else open({ project, kept });
        }}
        onBack={() => {
          setCreating(null);
        }}
      />
    );
  } else if (failed?.error) {
    content = (
      <ErrorPanel
        title="Couldn't load the form"
        error={failed.error}
        onRetry={() => void failed.refetch()}
      />
    );
  } else if (!templates.data || !roots.data || !workspaces.data || isPending) {
    content = (
      <div role="status" aria-label="Loading the form" className="p-4">
        <div className="h-60 max-w-2xl animate-pulse rounded-lg bg-muted" />
      </div>
    );
  } else if (!firstRoot || !firstWorkspace) {
    content = (
      <EmptyState
        icon={FolderPlus}
        title="Add a scan root first"
        hint="DevLab only creates projects in your scan roots."
        action={
          <Button
            onClick={() => {
              void navigate({ to: "/settings/$section", params: { section: "roots" } });
            }}
          >
            Open scan roots
          </Button>
        }
      />
    );
  } else {
    content = (
      <NewProjectForm
        templates={templates.data}
        roots={roots.data}
        workspaces={workspaces.data}
        initial={
          fields ?? {
            name: "",
            rootId: firstRoot.id,
            folder: "",
            workspaceId: firstWorkspace.id,
            template: templates.data[0]?.id ?? "",
            style: null,
            basics: DEFAULT_BASICS,
            library: NO_LIBRARY_CHOICES,
          }
        }
        onCreate={(project, source, next) => {
          setFields(next);
          setCreating({ project, source, workspaceId: next.workspaceId });
        }}
      />
    );
  }

  return (
    <>
      <PageHeader
        title="New project"
        actions={
          <Button
            variant="outline"
            onClick={() => {
              void navigate({ to: "/projects" });
            }}
          >
            <ArrowLeft aria-hidden />
            Back to projects
          </Button>
        }
      />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">{content}</div>
    </>
  );
}
