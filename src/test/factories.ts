import type { Project, StackInfo } from "@/core/types";

/** Test data builders. */

export function makeStack(overrides: Partial<StackInfo> = {}): StackInfo {
  return {
    stack: "node",
    root: "",
    framework: "React",
    language: "TypeScript",
    packageManager: null,
    manifestName: null,
    manifestDescription: null,
    version: null,
    targetFramework: null,
    monorepo: false,
    scripts: {},
    dependencies: [],
    ...overrides,
  };
}

/** The name doubles as the id. */
export function makeProject(name: string, overrides: Partial<Project> = {}): Project {
  return {
    id: name,
    path: `/code/${name}`,
    name,
    rootId: "r",
    workspaceId: "w1",
    description: "",
    stacks: [makeStack()],
    primaryStack: "node",
    hasGit: false,
    dirModifiedAt: "2026-01-01T00:00:00.000Z",
    artifacts: [],
    favorite: false,
    pinned: false,
    notes: "",
    missing: false,
    isNew: false,
    addedAt: "2026-01-01T00:00:00.000Z",
    scannedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}
