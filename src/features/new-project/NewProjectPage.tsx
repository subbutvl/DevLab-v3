import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ArrowLeft, FolderPlus } from "lucide-react";
import { useState, type ReactNode } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { PageHeader } from "@/components/common/PageHeader";
import { Button } from "@/components/ui/button";
import { DEFAULT_BASICS } from "@/core/projects/basics";
import { useLauncher } from "@/features/launch";
import { NO_LIBRARY_CHOICES } from "@/features/library";
import { useScanRoots } from "@/features/scan-import";
import { useActiveWorkspace, useWorkspaces } from "@/features/workspaces";
import { listTemplates, type NewProject } from "@/lib/ipc/scaffold";
import { queryKeys } from "@/lib/queryKeys";
import { NewProjectForm, type NewProjectFields } from "./NewProjectForm";
import { NewProjectSteps, type Afterwards } from "./NewProjectSteps";

interface Creating {
  project: NewProject;
  workspaceId: string;
  afterwards: Afterwards;
}

/** Creates a project from a template (SPEC-phase-4.md §3 to §6). */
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
  // A new project has no editor of its own yet.
  const editor = useLauncher().editorFor({ id: "", name: "", path: "", editorId: null });
  /** Kept, so that trying again doesn't start with an empty form. */
  const [fields, setFields] = useState<NewProjectFields | null>(null);
  const [creating, setCreating] = useState<Creating | null>(null);

  let content: ReactNode;
  const failed = [templates, roots, workspaces].find((query) => query.isError);
  const [firstRoot] = roots.data ?? [];
  const firstWorkspace = active ?? workspaces.data?.[0];
  if (creating) {
    content = (
      <NewProjectSteps
        project={creating.project}
        workspaceId={creating.workspaceId}
        afterwards={creating.afterwards}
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
            git: true,
            openEditor: false,
          }
        }
        editor={editor?.label ?? null}
        onCreate={(project, afterwards, next) => {
          setFields(next);
          setCreating({ project, afterwards, workspaceId: next.workspaceId });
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
      {/* "relative", because check boxes and lists add hidden inputs to forms. Without it, they
          make the whole window scroll too. */}
      <div className="relative flex min-h-0 flex-1 flex-col overflow-y-auto">{content}</div>
    </>
  );
}
