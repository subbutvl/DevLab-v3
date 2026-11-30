import { useBlocker } from "@tanstack/react-router";
import { useEffect } from "react";
import { setUnsavedFile } from "@/lib/ipc/files";
import { toastError } from "@/lib/utils/toast";

/**
 * Protects work that isn't saved yet. `name` is what it's called, or null if there is none.
 * Rust asks before the window closes. Other pages, also from the tray, wait for an answer:
 * show a question while the result is "blocked". There can't be a draft in the Files tab at
 * the same time, because leaving it asks first.
 */
export function useUnsavedWork(name: string | null) {
  useEffect(() => {
    if (name === null) return;
    const failed = (error: unknown) => {
      toastError("DevLab may not ask before closing with unsaved changes", error);
    };
    setUnsavedFile(name).catch(failed);
    return () => {
      setUnsavedFile(null).catch(failed);
    };
  }, [name]);

  return useBlocker({
    shouldBlockFn: () => name !== null,
    enableBeforeUnload: () => name !== null, // a page reload
    withResolver: true,
  });
}
