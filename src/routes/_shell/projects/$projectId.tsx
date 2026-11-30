import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { ProjectDetailPage } from "@/features/projects/ProjectDetailPage";

const searchSchema = z.object({
  /** No tab means Overview. */
  tab: z.enum(["files", "git"]).optional().catch(undefined),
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
  const { tab = "overview", file = null, edit = false } = Route.useSearch();
  return <ProjectDetailPage projectId={projectId} tab={tab} file={file} startEditing={edit} />;
}
