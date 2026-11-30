import { Monitor, Moon, Sun } from "lucide-react";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { defaultImportWorkspace } from "@/core/workspaces";
import { DesktopSettings } from "@/features/desktop";
import { usePreferences } from "@/features/preferences";
import { useWorkspaces, WorkspaceSelect } from "@/features/workspaces";
import { useThemeStore } from "@/lib/stores/theme";
import { SegmentedControl } from "@/components/common/SegmentedControl";
import { SettingRow } from "@/components/common/SettingRow";

const THEMES = [
  { value: "system", label: "System", icon: Monitor },
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
] as const;

const DATE_FORMATS = [
  { value: "relative", label: "3d ago" },
  { value: "absolute", label: "Date" },
] as const;

export function GeneralSection() {
  const theme = useThemeStore((state) => state.preference);
  const setTheme = useThemeStore((state) => state.setPreference);

  return (
    <section aria-labelledby="settings-general" className="max-w-2xl">
      <h2 id="settings-general" className="mb-1 text-title">
        General
      </h2>
      <SettingRow label="Theme" description="Follow the system, or always use light or dark.">
        <SegmentedControl label="Theme" options={THEMES} value={theme} onChange={setTheme} />
      </SettingRow>
      <SavedPreferences />
      <DesktopSettings />
    </section>
  );
}

/** The settings that are stored in the database. */
function SavedPreferences() {
  const { query, preferences, save } = usePreferences();
  const workspaces = useWorkspaces();
  const failed = [query, workspaces].find((item) => item.isError);

  if (failed?.error) {
    return (
      <ErrorPanel
        title="Couldn't load the settings"
        error={failed.error}
        onRetry={() => void failed.refetch()}
      />
    );
  }
  if (!query.data || !workspaces.data) return null;
  const workspace = defaultImportWorkspace(workspaces.data, preferences.defaultWorkspaceId);

  return (
    <>
      <SettingRow label="Dates" description="How dates are shown. Hover for the full date.">
        <SegmentedControl
          label="Dates"
          options={DATE_FORMATS}
          value={preferences.dateFormat}
          onChange={(dateFormat) => {
            save.mutate({ dateFormat });
          }}
        />
      </SettingRow>
      <div className="border-b py-3">
        <WorkspaceSelect
          label="Import new projects into"
          workspaces={workspaces.data}
          value={workspace?.id ?? ""}
          onChange={(defaultWorkspaceId) => {
            save.mutate({ defaultWorkspaceId });
          }}
        />
      </div>
    </>
  );
}
