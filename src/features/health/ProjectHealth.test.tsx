import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { createQueryClient } from "@/app/queryClient";
import type * as Settings from "@/db/settings";
import { makeGit, makeProject, makeStack } from "@/test/factories";
import { ProjectBuildsPanel } from "./ProjectBuildsPanel";
import { ProjectDependenciesPanel } from "./ProjectDependenciesPanel";
import { ProjectTriagePanel } from "./ProjectTriagePanel";

vi.mock("@/db", () => ({ getDb: () => Promise.resolve({}) }));
vi.mock("@/db/settings", async (original) => ({
  ...(await original<typeof Settings>()),
  // The defaults, as if nothing was saved.
  getSetting: (_db: unknown, _key: string, _schema: unknown, fallback: unknown) =>
    Promise.resolve(fallback),
}));
vi.mock("@/db/dependencyChecks", () => ({
  listDependencyChecks: () => Promise.reject(new Error("The database is locked.")),
  saveDependencyCheck: vi.fn(),
}));
vi.mock("@/db/projectRuns", () => ({
  listProjectRuns: () => Promise.reject(new Error("The database is locked.")),
  saveProjectRun: vi.fn(),
}));
vi.mock("@/lib/ipc/gitChanges", () => ({
  listTrusted: () => Promise.resolve(["/code/app"]),
  askForTrust: vi.fn(),
}));

function show(ui: ReactNode) {
  return render(<QueryClientProvider client={createQueryClient()}>{ui}</QueryClientProvider>);
}

const npm = makeStack({ packageManager: "npm", scripts: { build: "vite build" } });

describe("a project's Health tab", () => {
  it("doesn't call unknown git work lost", async () => {
    const project = makeProject("app", {
      hasGit: true,
      lastActivityAt: null,
      git: makeGit({ unpushedCount: null, stashCount: null }),
    });
    show(<ProjectTriagePanel project={project} />);
    expect(await screen.findByText(/^Possibly at risk/)).toBeInTheDocument();
    expect(screen.queryByText(/would be lost with it/)).not.toBeInTheDocument();
  });

  it("shows why the last checks are missing instead of “Not checked”", async () => {
    show(<ProjectDependenciesPanel project={makeProject("app", { stacks: [npm] })} />);
    expect(await screen.findByText(/^Couldn't load the last checks/)).toBeInTheDocument();
    expect(screen.queryByText("Not checked")).not.toBeInTheDocument();
  });

  it("shows why the last builds are missing instead of “Never run”", async () => {
    show(<ProjectBuildsPanel project={makeProject("app", { stacks: [npm], hasGit: true })} />);
    expect(await screen.findByText(/^Couldn't load the last builds/)).toBeInTheDocument();
    expect(screen.queryByText("Never run")).not.toBeInTheDocument();
  });
});
