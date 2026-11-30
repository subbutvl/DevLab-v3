export const queryKeys = {
  app: {
    version: ["app", "version"] as const,
  },
  apps: {
    list: ["apps", "list"] as const,
  },
  data: {
    folder: ["data", "folder"] as const,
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
  readme: (projectPath: string) => ["readme", projectPath] as const,
  files: {
    project: (projectPath: string) => ["files", projectPath] as const,
    folders: (projectPath: string) => ["files", projectPath, "folder"] as const,
    folder: (projectPath: string, folder: string) =>
      ["files", projectPath, "folder", folder] as const,
    file: (projectPath: string, file: string) => ["files", projectPath, "file", file] as const,
    contents: (projectPath: string, path: string) =>
      ["files", projectPath, "contents", path] as const,
  },
  settings: {
    preferences: ["settings", "preferences"] as const,
    activity: ["settings", "activity"] as const,
    gitBannerDismissed: ["settings", "gitBannerDismissed"] as const,
    activeWorkspace: ["settings", "activeWorkspace"] as const,
    projectView: (scope: string) => ["settings", "projectView", scope] as const,
  },
} as const;
