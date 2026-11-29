import { createFileRoute, redirect } from "@tanstack/react-router";

// M4 sends first-run users (no scan roots) to /onboarding instead.
export const Route = createFileRoute("/")({
  beforeLoad: () => {
    throw redirect({ to: "/projects" });
  },
});
