export const queryKeys = {
  app: {
    version: ["app", "version"] as const,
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
  },
} as const;
