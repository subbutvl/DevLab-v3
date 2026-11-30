export const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.userAgent);

export const REVEAL_LABEL = isMac ? "Show in Finder" : "Show in Explorer";
