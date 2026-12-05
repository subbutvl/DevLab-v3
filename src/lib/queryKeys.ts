export const queryKeys = {
  app: {
    version: ["app", "version"] as const,
  },
  apps: {
    list: ["apps", "list"] as const,
  },
  /** The tools that create projects. */
  tools: ["tools"] as const,
  catalog: ["catalog"] as const,
  /** The user's own presets for new projects. */
  stackPresets: ["stackPresets"] as const,
  /** Disk sizes and other health data (Phase 7). */
  health: {
    sizes: ["health", "sizes"] as const,
    /** Kept by Rust (ADR-0016). */
    archiveFolder: ["health", "archiveFolder"] as const,
    dependencyChecks: ["health", "dependencyChecks"] as const,
    projectRuns: ["health", "projectRuns"] as const,
  },
  context: {
    all: ["context"] as const,
    /** Tracked files of a project, compared with the library. */
    drift: (projectId: string) => ["context", "drift", projectId] as const,
    tracked: (projectId: string, file: object | null) =>
      ["context", "tracked", projectId, file] as const,
    /** Other projects matter, because nested ones have their own files. */
    inProject: (
      projectId: string,
      projects: readonly { id: string; name: string; path: string }[],
      ignorePatterns: readonly string[],
    ) => ["context", "inProject", projectId, projects, ignorePatterns] as const,
    /** AI context files. Other projects or ignore patterns are another search. */
    found: (
      projects: readonly { id: string; name: string; path: string }[],
      ignorePatterns: readonly string[],
    ) => ["context", "found", projects, ignorePatterns] as const,
    /** Belongs to one search. */
    compared: (foundAt: number) => ["context", "compared", foundAt] as const,
  },
  library: {
    all: ["library"] as const,
    state: ["library", "state"] as const,
    items: ["library", "items"] as const,
    remote: ["library", "remote"] as const,
    kits: ["library", "kits"] as const,
    file: (path: string | null) => ["library", "file", path] as const,
    history: (path: string) => ["library", "history", path] as const,
    diff: (path: string, hash: string | null) => ["library", "diff", path, hash] as const,
  },
  /** Not part of `library`: a refresh must not change what is being confirmed. */
  kitPreview: (key: string, projectId: string) => ["kitPreview", key, projectId] as const,
  /** The global shortcut and the tray. */
  desktop: ["desktop"] as const,
  data: {
    folder: ["data", "folder"] as const,
  },
  git: {
    version: ["git", "version"] as const,
    /** Everything that depends on a repository or on trust, but not the version. */
    all: ["gitRepo"] as const,
    trusted: ["gitRepo", "trusted"] as const,
    repo: (projectPath: string) => ["gitRepo", projectPath] as const,
    refs: (projectPath: string) => ["gitRepo", projectPath, "refs"] as const,
    historyStart: (projectPath: string, all: boolean) =>
      ["gitRepo", projectPath, "historyStart", all] as const,
    changes: (projectPath: string) => ["gitRepo", projectPath, "changes"] as const,
    diff: (projectPath: string, key: string, original: string | null) =>
      ["gitRepo", projectPath, "diff", key, original] as const,
  },
  /** Commits never change, so a refresh of the repository doesn't read them again. */
  gitObjects: {
    repo: (projectPath: string) => ["gitObjects", projectPath] as const,
    log: (projectPath: string, start: readonly string[]) =>
      ["gitObjects", projectPath, "log", start] as const,
    commit: (projectPath: string, hash: string) =>
      ["gitObjects", projectPath, "commit", hash] as const,
    diff: (projectPath: string, hash: string, path: string | null) =>
      ["gitObjects", projectPath, "diff", hash, path] as const,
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
