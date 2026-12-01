import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { LibraryPage } from "@/features/library/LibraryPage";

const searchSchema = z.object({
  /** No view means the found files. */
  view: z.enum(["items", "kits", "sync", "compare"]).optional().catch(undefined),
});

export const Route = createFileRoute("/_shell/library")({
  validateSearch: searchSchema,
  component: LibraryRoute,
});

function LibraryRoute() {
  const { view = "files" } = Route.useSearch();
  return <LibraryPage view={view} />;
}
