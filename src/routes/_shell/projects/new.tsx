import { createFileRoute } from "@tanstack/react-router";
import { NewProjectPage } from "@/features/new-project/NewProjectPage";

export const Route = createFileRoute("/_shell/projects/new")({
  component: NewProjectPage,
});
