/** Windows and macOS ignore the case of paths by default; Linux doesn't. */
export const PATHS_IGNORE_CASE =
  typeof navigator === "undefined" || !/Linux/i.test(navigator.userAgent);

export const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.userAgent);

/** Where deleted files go. */
export const TRASH_NAME = isMac ? "Trash" : "Recycle Bin";

export const REVEAL_LABEL = isMac ? "Show in Finder" : "Show in Explorer";
