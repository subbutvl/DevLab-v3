export const queryKeys = {
  app: {
    version: ["app", "version"] as const,
  },
  git: {
    version: ["git", "version"] as const,
  },
  /** Rust allowlist merged with SQLite metadata. */
  scanRoots: {
    list: ["scanRoots", "list"] as const,
  },
  workspaces: {
    list: ["workspaces", "list"] as const,
  },
  projects: {
    all: ["projects"] as const,
    list: ["projects", "list"] as const,
    namesIn: (workspaceId: string) => ["projects", "names", workspaceId] as const,
  },
  settings: {
    activity: ["settings", "activity"] as const,
    gitBannerDismissed: ["settings", "gitBannerDismissed"] as const,
    activeWorkspace: ["settings", "activeWorkspace"] as const,
    projectView: (scope: string) => ["settings", "projectView", scope] as const,
  },
} as const;
