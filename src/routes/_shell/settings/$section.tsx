import { createFileRoute, redirect } from "@tanstack/react-router";
import { SettingsPage } from "@/features/settings/SettingsPage";
import { DEFAULT_SETTINGS_SECTION, isSettingsSection } from "@/features/settings/sections";

export const Route = createFileRoute("/_shell/settings/$section")({
  beforeLoad: ({ params }) => {
    if (!isSettingsSection(params.section)) {
      throw redirect({
        to: "/settings/$section",
        params: { section: DEFAULT_SETTINGS_SECTION },
        replace: true,
      });
    }
    return { section: params.section };
  },
  component: SettingsRoute,
});

function SettingsRoute() {
  const { section } = Route.useRouteContext();
  return <SettingsPage section={section} />;
}
