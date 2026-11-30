import { Outlet } from "@tanstack/react-router";
import { BackgroundRefresh } from "@/features/activity";
import { TrayProjects } from "@/features/desktop";
import { UnsavedGuard } from "@/features/files";
import { CommandPalette } from "@/features/palette";
import { RescanController } from "@/features/scan-import";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { useLayoutStore } from "@/lib/stores/layout";
import { Sidebar } from "./Sidebar";
import { useMenuActions } from "./useMenuActions";
import { useRescanShortcut } from "./useRescanShortcut";

/** Below 1100 px window width the sidebar is forced to icons (DESIGN-SYSTEM.md §3). */
const NARROW_QUERY = "(max-width: 1099px)";

export function AppShell() {
  useMenuActions();
  useRescanShortcut();
  const isNarrow = useMediaQuery(NARROW_QUERY);
  const userCollapsed = useLayoutStore((state) => state.sidebarCollapsed);
  const toggleSidebar = useLayoutStore((state) => state.toggleSidebar);

  return (
    <div className="flex h-full overflow-hidden">
      <Sidebar
        collapsed={isNarrow || userCollapsed}
        {...(isNarrow ? {} : { onToggle: toggleSidebar })}
      />
      <main className="flex min-w-180 flex-1 flex-col overflow-hidden">
        <Outlet />
      </main>
      <RescanController />
      <BackgroundRefresh />
      <CommandPalette />
      <UnsavedGuard />
      <TrayProjects />
    </div>
  );
}
