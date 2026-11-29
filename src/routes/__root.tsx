import { createRootRouteWithContext, Outlet } from "@tanstack/react-router";
import { ErrorScreen } from "@/app/ErrorScreen";
import type { RouterContext } from "@/app/router";

export const Route = createRootRouteWithContext<RouterContext>()({
  component: Outlet,
  errorComponent: ({ error, reset }) => <ErrorScreen error={error} reset={reset} />,
});
