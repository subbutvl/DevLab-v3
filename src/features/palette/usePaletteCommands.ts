import { useNavigate } from "@tanstack/react-router";
import type { PaletteCommand } from "@/core/palette";
import { ALL_PROJECTS } from "@/core/projects/view";
import { useActiveWorkspace, useWorkspaces } from "@/features/workspaces";
import { useScanStore } from "@/lib/stores/scan";
import { useResolvedTheme, useThemeStore } from "@/lib/stores/theme";

export interface RunnableCommand extends PaletteCommand {
  run: () => void;
}

export function usePaletteCommands(onNewWorkspace: () => void): RunnableCommand[] {
  const navigate = useNavigate();
  const workspaces = useWorkspaces();
  const { active, setActive } = useActiveWorkspace();
  const theme = useResolvedTheme();
  const setTheme = useThemeStore((state) => state.setPreference);
  const requestRescan = useScanStore((state) => state.requestRescan);
  const scanRunning = useScanStore((state) => state.activity !== null);

  const scopes = [{ id: ALL_PROJECTS, name: "All projects" }, ...(workspaces.data ?? [])];

  return [
    ...(scanRunning
      ? [] // only one scan runs at a time
      : [
          {
            id: "rescan",
            label: "Rescan all",
            keywords: "scan refresh find projects",
            run: requestRescan,
          },
        ]),
    {
      id: "library",
      label: "Go to Library",
      keywords: "ai context rules prompts agents skills claude",
      run: () => {
        void navigate({ to: "/library" });
      },
    },
    {
      id: "health",
      label: "Go to Health",
      keywords: "disk size space build folders node_modules cleanup",
      run: () => {
        void navigate({ to: "/health" });
      },
    },
    {
      id: "settings",
      label: "Settings",
      keywords: "preferences options",
      run: () => {
        void navigate({ to: "/settings/$section", params: { section: "general" } });
      },
    },
    {
      id: "new-workspace",
      label: "New workspace",
      keywords: "create add",
      run: onNewWorkspace,
    },
    {
      id: "toggle-theme",
      label: `Use ${theme === "dark" ? "light" : "dark"} theme`,
      keywords: "toggle theme color mode",
      run: () => {
        setTheme(theme === "dark" ? "light" : "dark");
      },
    },
    ...scopes
      .filter((scope) => scope.id !== active)
      .map((scope) => ({
        id: `workspace-${scope.id}`,
        label: `Switch to ${scope.name}`,
        keywords: "workspace go",
        run: () => {
          setActive(scope.id);
          void navigate({ to: "/projects" });
        },
      })),
  ];
}
