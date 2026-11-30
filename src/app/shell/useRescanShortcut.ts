import { useEffect } from "react";
import { useScanStore } from "@/lib/stores/scan";

/**
 * Ctrl/Cmd+R rescans. The native menu has the same shortcut, but a focused webview can
 * see the key first and would reload the page. If both fire, only one rescan runs.
 */
export function useRescanShortcut(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const isShortcut =
        (event.ctrlKey || event.metaKey) &&
        !event.shiftKey &&
        !event.altKey &&
        event.key.toLowerCase() === "r";
      if (!isShortcut) return;
      event.preventDefault();
      if (!event.repeat) useScanStore.getState().requestRescan();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);
}
