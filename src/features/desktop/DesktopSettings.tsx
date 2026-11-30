import { ErrorPanel } from "@/components/common/ErrorPanel";
import { SettingRow } from "@/components/common/SettingRow";
import { Checkbox } from "@/components/ui/checkbox";
import { useDesktopState, useSetTray } from "./queries";
import { ShortcutField } from "./ShortcutField";

/** The global shortcut and the tray icon. Both are off by default. */
export function DesktopSettings() {
  const state = useDesktopState();
  const save = useSetTray();

  if (state.isError) {
    return (
      <ErrorPanel
        title="Couldn't load the shortcut and tray settings"
        error={state.error}
        onRetry={() => void state.refetch()}
      />
    );
  }
  if (!state.data) return null;
  const { shortcut, shortcutProblem, tray, keepRunning } = state.data;

  return (
    <>
      <SettingRow
        label="Global shortcut"
        description="Opens DevLab with its command palette from any program. While DevLab runs, other programs can't use this shortcut."
        controlId="global-shortcut"
      >
        <ShortcutField id="global-shortcut" shortcut={shortcut} savedProblem={shortcutProblem} />
      </SettingRow>
      <SettingRow
        label="Tray icon"
        description="Shows your pinned and recent projects."
        controlId="tray-icon"
      >
        <Checkbox
          id="tray-icon"
          checked={tray}
          disabled={save.isPending}
          onCheckedChange={(checked) => {
            save.mutate({ tray: checked === true, keepRunning: false });
          }}
        />
      </SettingRow>
      <SettingRow
        label="Keep running in the tray"
        description="Closing the window only hides it. Needs the tray icon. To quit, use the tray's menu or DevLab's own."
        controlId="keep-running"
      >
        <Checkbox
          id="keep-running"
          checked={keepRunning}
          disabled={!tray || save.isPending}
          onCheckedChange={(checked) => {
            save.mutate({ tray, keepRunning: checked === true });
          }}
        />
      </SettingRow>
    </>
  );
}
