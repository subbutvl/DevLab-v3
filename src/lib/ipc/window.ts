import { listen, TauriEvent, type UnlistenFn } from "@tauri-apps/api/event";

/**
 * Calls `handler` when the app window regains focus. It can be called twice for one
 * change: the webview's own event isn't sent when only the native window gets focus, so
 * this listens to both.
 */
export async function onWindowFocus(handler: () => void): Promise<UnlistenFn> {
  const unlisten = await listen(TauriEvent.WINDOW_FOCUS, handler);
  window.addEventListener("focus", handler);
  return () => {
    unlisten();
    window.removeEventListener("focus", handler);
  };
}
