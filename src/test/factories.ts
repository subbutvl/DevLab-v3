import type { GitSummary, Project, ProjectDraft, StackInfo } from "@/core/types";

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
    runtimeVersion: null,
    monorepo: false,
    scripts: {},
    dependencies: [],
    ...overrides,
  };
}

/** A clean repository on main, without commits. */
export function makeGit(overrides: Partial<GitSummary> = {}): GitSummary {
  return {
    branch: "main",
    detached: false,
    lastCommitAt: null,
    lastCommitMessage: null,
    dirtyCount: 0,
    untrackedCount: 0,
    remoteUrl: "https://example.com/app.git",
    ahead: 0,
    behind: 0,
    unpushedCount: 0,
    stashCount: 0,
    ...overrides,
  };
}

/** Lives at /r/<name>, in the scan root "r". */
export function makeDraft(name: string, overrides: Partial<ProjectDraft> = {}): ProjectDraft {
  return {
    rootId: "r",
    path: `/r/${name}`,
    name,
    description: "",
    stacks: [makeStack()],
    primaryStack: "node",
    hasGit: false,
    dirModifiedAt: null,
    artifacts: [],
    detectionErrors: [],
    activity: null,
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
    git: null,
    gitError: null,
    lastActivityAt: null,
    activitySource: null,
    dirModifiedAt: "2026-01-01T00:00:00.000Z",
    artifacts: [],
    favorite: false,
    pinned: false,
    notes: "",
    tags: [],
    lastOpenedAt: null,
    editorId: null,
    missing: false,
    archive: null,
    isNew: false,
    addedAt: "2026-01-01T00:00:00.000Z",
    scannedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}
