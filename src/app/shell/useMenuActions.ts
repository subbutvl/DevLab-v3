import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { onMenuAction, type MenuAction } from "@/lib/ipc/menu";

/** Routes native app-menu actions (src-tauri/src/menu.rs) to the UI. */
export function useMenuActions(): void {
  const navigate = useNavigate();

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;

    const handlers: Record<MenuAction, () => void> = {
      settings: () => {
        void navigate({ to: "/settings/$section", params: { section: "general" } });
      },
    };

    void onMenuAction((action) => {
      handlers[action]();
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [navigate]);
}
