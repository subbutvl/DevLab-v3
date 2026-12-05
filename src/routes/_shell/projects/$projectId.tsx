import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { ProjectDetailPage } from "@/features/projects/ProjectDetailPage";

const searchSchema = z.object({
  /** No tab means Overview. */
  tab: z.enum(["files", "git", "context", "health"]).optional().catch(undefined),
  /** In the Git tab. No view means the changes. */
  view: z.enum(["history"]).optional().catch(undefined),
  /** The open file in the Files tab, relative to the project. */
  file: z.string().optional().catch(undefined),
  /** Opens that file ready for editing. */
  edit: z.boolean().optional().catch(undefined),
});

export const Route = createFileRoute("/_shell/projects/$projectId")({
  validateSearch: searchSchema,
  component: ProjectDetailRoute,
});

function ProjectDetailRoute() {
  const { projectId } = Route.useParams();
  const search = Route.useSearch();
  const { tab = "overview", view = "changes", file = null, edit = false } = search;
  return (
    <ProjectDetailPage
      projectId={projectId}
      tab={tab}
      gitView={view}
      file={file}
      startEditing={edit}
    />
  );
}
