import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/app/shell/AppShell";

/** Pathless layout: everything except onboarding renders inside the sidebar shell. */
export const Route = createFileRoute("/_shell")({
  component: AppShell,
});
