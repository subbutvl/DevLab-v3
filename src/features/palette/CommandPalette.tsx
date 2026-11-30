import { useEffect, useState } from "react";
import { WorkspaceDialog } from "@/features/workspaces";
import { usePaletteStore } from "@/lib/stores/palette";
import { PaletteDialog } from "./PaletteDialog";

/**
 * Ctrl/Cmd+K. The native menu has the same shortcut, but a focused webview can see the key
 * first. Both only open the palette, so it doesn't matter if both fire.
 */
function usePaletteShortcut(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const isShortcut =
        (event.ctrlKey || event.metaKey) &&
        !event.shiftKey &&
        !event.altKey &&
        event.key.toLowerCase() === "k";
      if (!isShortcut) return;
      event.preventDefault();
      usePaletteStore.getState().show();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);
}

/** The command palette (SPEC-phase-1.md §11). Mounted once in the app shell. */
export function CommandPalette() {
  usePaletteShortcut();
  const open = usePaletteStore((state) => state.open);
  const hide = usePaletteStore((state) => state.hide);
  const [creatingWorkspace, setCreatingWorkspace] = useState(false);

  return (
    <>
      {open ? (
        <PaletteDialog
          onClose={hide}
          onNewWorkspace={() => {
            setCreatingWorkspace(true);
          }}
        />
      ) : null}
      {creatingWorkspace ? (
        <WorkspaceDialog
          workspace={null}
          onClose={() => {
            setCreatingWorkspace(false);
          }}
        />
      ) : null}
    </>
  );
}
